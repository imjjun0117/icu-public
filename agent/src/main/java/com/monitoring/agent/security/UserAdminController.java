package com.monitoring.agent.security;

import com.monitoring.agent.web.ApiPage;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

// 사용자 계정 및 프로젝트 권한 설정 처리
@RestController
@RequestMapping("/api/v1/settings/users")
public class UserAdminController {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcTemplate db;
    private final PasswordEncoder passwords;

    UserAdminController(JdbcTemplate db, PasswordEncoder passwords) {
        this.db = db;
        this.passwords = passwords;
    }

    @GetMapping
    ApiPage<Map<String, Object>> list(
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "50") int size) {
        if (page < 0 || size < 1 || size > 200) {
            throw new IllegalArgumentException("PAGE_INVALID");
        }
        var rows =
                db.queryForList(
                        "select u.username,u.name,u.email,u.role,r.name as"
                            + " role_name,u.enabled,u.created_at,u.updated_at from app_users u join"
                            + " app_roles r on r.role_id=u.role order by u.username limit ? offset"
                            + " ?",
                        size,
                        (long) page * size);
        var assignments =
                db.queryForList(
                        "select username,project_id from user_project_access order by project_id");
        for (var row : rows) {
            row.put(
                    "project_ids",
                    assignments.stream()
                            .filter(a -> row.get("username").equals(a.get("username")))
                            .map(a -> a.get("project_id"))
                            .toList());
        }
        Long total = db.queryForObject("select count(*) from app_users", Long.class);
        return new ApiPage<>(rows, page, size, total == null ? 0 : total);
    }

    @PostMapping
    @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    @Transactional
    Map<String, String> create(@RequestBody UserWrite value) {
        validate(value, true);
        db.execute("select pg_advisory_xact_lock(hashtext('hermes.user-administration'))");
        String temporary = temporaryPassword();
        db.update(
                """
                insert into app_users(username,name,email,password_hash,role,enabled,password_state)
                values(?,?,?,?,?,true,'TEMPORARY')
                """,
                value.username(), value.name(), value.email(), passwords.encode(temporary), value.role());
        assignments(value);
        return Map.of("temporaryPassword", temporary);
    }

    @PostMapping("/{username}/reset-password")
    @Transactional
    Map<String, String> resetPassword(@PathVariable("username") String username) {
        if (username.equals(SecurityContextHolder.getContext().getAuthentication().getName())) {
            throw new IllegalArgumentException("SELF_RESET_FORBIDDEN");
        }
        String temporary = temporaryPassword();
        int changed = db.update(
                """
                update app_users set password_hash=?, password_state='TEMPORARY',
                    security_version=security_version+1, updated_at=now()
                where username=? and enabled
                """, passwords.encode(temporary), username);
        if (changed != 1) {
            throw new IllegalArgumentException("USER_UNAVAILABLE");
        }
        return Map.of("temporaryPassword", temporary);
    }

    private static String temporaryPassword() {
        byte[] bytes = new byte[18];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    @PutMapping("/{username}")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    @Transactional
    void update(@PathVariable("username") String username, @RequestBody UserWrite value) {
        validate(value, false);
        if (!username.equals(value.username())) {
            throw new IllegalArgumentException("USER_INVALID");
        }
        db.execute("select pg_advisory_xact_lock(hashtext('hermes.user-administration'))");
        if (username.equals(SecurityContextHolder.getContext().getAuthentication().getName())
                && (!value.enabled() || !"ADMIN".equals(value.role()))) {
            throw new IllegalArgumentException("SELF_ADMIN_REQUIRED");
        }
        var original =
                db.queryForMap(
                        "select role,enabled,name,email from app_users where username=? for update", username);
        if ("ADMIN".equals(original.get("role"))
                && Boolean.TRUE.equals(original.get("enabled"))
                && (!value.enabled() || !"ADMIN".equals(value.role()))) {
            Long admins =
                    db.queryForObject(
                            "select count(*) from app_users where enabled and role='ADMIN'",
                            Long.class);
            if (admins == null || admins <= 1) {
                throw new IllegalArgumentException("LAST_ADMIN_REQUIRED");
            }
        }
        if ((original.get("name") != null && value.name() == null)
                || (original.get("email") != null && value.email() == null)) {
            throw new IllegalArgumentException("USER_PROFILE_REQUIRED");
        }
        db.update(
                """
                update app_users set name=?,email=?,role=?,enabled=?,updated_at=now(),
                    security_version=security_version+case when enabled<>? then 1 else 0 end
                where username=?
                """,
                value.name(), value.email(), value.role(), value.enabled(), value.enabled(), username);
        assignments(value);
    }

    private void assignments(UserWrite value) {
        // 변경되지 않은 권한은 유지하여 불필요한 회수·부여 이력 방지
        var existing =
                db.queryForList(
                        "select project_id from user_project_access where username=?",
                        String.class,
                        value.username());
        for (String id : existing) {
            if (!value.projectIds().contains(id)) {
                db.update(
                        "delete from user_project_access where username=? and project_id=?",
                        value.username(),
                        id);
            }
        }
        for (String id : value.projectIds()) {
            if (!existing.contains(id)) {
                db.update(
                        "insert into user_project_access(username,project_id) values(?,?)",
                        value.username(),
                        id);
            }
        }
    }

    private void validate(UserWrite value, boolean creating) {
        if (value == null
                || value.username() == null
                || !value.username().matches("[A-Za-z0-9][A-Za-z0-9._@-]{1,79}")
                || !Boolean.TRUE.equals(
                        db.queryForObject(
                                "select exists(select 1 from app_roles where role_id=? and"
                                    + " enabled)",
                                Boolean.class,
                                value.role()))
                || value.enabled() == null
                || value.projectIds() == null
                || value.projectIds().size() > 200
                || value.projectIds().stream()
                        .anyMatch(id -> id == null || !id.matches("[a-z0-9][a-z0-9._-]{1,63}"))
                || value.projectIds().stream().distinct().count() != value.projectIds().size()
                || ("ADMIN".equals(value.role()) && !value.projectIds().isEmpty())) {
            throw new IllegalArgumentException("USER_INVALID");
        }
        if ((creating && (!value.enabled() || value.name() == null || value.email() == null))
                || (value.name() != null && (value.name().isBlank() || value.name().length() > 80))
                || (value.email() != null && (value.email().length() > 254
                        || !value.email().matches("[^\\s@,;<>]+@[^\\s@,;<>]+\\.[^\\s@,;<>]+")))) {
            throw new IllegalArgumentException("USER_PROFILE_INVALID");
        }
        for (String id : value.projectIds()) {
            if (!Boolean.TRUE.equals(
                    db.queryForObject(
                            "select exists(select 1 from projects where project_id=?)",
                            Boolean.class,
                            id))) {
                throw new IllegalArgumentException("PROJECT_NOT_FOUND");
            }
        }
    }

    public record UserWrite(
            String username,
            String name,
            String email,
            String role,
            Boolean enabled,
            List<String> projectIds) {}
}
