package com.monitoring.agent.security;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;

// 가입 신청과 관리자 심사를 분리하여 승인 전 계정 접근 차단
@Service
public class RegistrationService {
    private static final String PROOF = "hermes.registrationProof";
    private final JdbcTemplate db;
    private final PasswordEncoder passwords;

    RegistrationService(JdbcTemplate db, PasswordEncoder passwords) {
        this.db = db;
        this.passwords = passwords;
    }

    @Transactional
    public Application submit(Submission value, HttpServletRequest request) {
        validate(value);
        lockUsers();
        if (exists("app_users", value.username())
                || exists("registration_requests", value.username())) {
            throw new RegistrationException(HttpStatus.CONFLICT, "USERNAME_TAKEN");
        }
        Long id =
                db.queryForObject(
                        """
                        insert into registration_requests (
                            username
                            ,name
                            ,email
                            ,password_hash
                        )
                        values (?, ?, ?, ?)
                        returning id
                        """,
                        Long.class,
                        value.username(),
                        value.name().trim(),
                        value.email().trim(),
                        passwords.encode(value.password()));
        remember(request, id);
        return find(id, false);
    }

    public Application current(HttpServletRequest request) {
        return find(provenId(request), false);
    }

    @Transactional
    public Application resubmit(Submission value, HttpServletRequest request) {
        validate(value);
        lockUsers();
        Application previous = find(provenId(request), true);
        if (!"REJECTED".equals(previous.status())
                || !previous.username().equals(value.username())) {
            throw new RegistrationException(HttpStatus.CONFLICT, "REGISTRATION_STATE_CHANGED");
        }
        if (exists("app_users", value.username())) {
            throw new RegistrationException(HttpStatus.CONFLICT, "USERNAME_TAKEN");
        }
        db.update(
                """
                update registration_requests
                set name = ?
                    ,email = ?
                    ,password_hash = ?
                    ,status = 'PENDING'
                    ,updated_at = now()
                    ,reviewed_at = null
                    ,reviewed_by = null
                    ,rejection_reason = null
                where id = ?
                """,
                value.name().trim(),
                value.email().trim(),
                passwords.encode(value.password()),
                previous.id());
        remember(request, previous.id());
        return find(previous.id(), false);
    }

    // 로그인 실패 시 신청 비밀번호까지 일치한 경우에만 상태 조회 증명 발급
    public String proveFailedLogin(HttpServletRequest request) {
        String username = request.getParameter("username");
        String password = request.getParameter("password");
        if (username == null
                || username.length() > 80
                || password == null
                || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            return null;
        }
        var rows =
                db.queryForList(
                        """
                        select id
                            ,password_hash
                            ,status
                        from registration_requests
                        where username = ?
                            and status in ('PENDING', 'REJECTED')
                        """,
                        username);
        if (rows.isEmpty()
                || exists("app_users", username)
                || !passwords.matches(password, (String) rows.getFirst().get("password_hash"))) {
            return null;
        }
        remember(request, ((Number) rows.getFirst().get("id")).longValue());
        return (String) rows.getFirst().get("status");
    }

    public ApplicationPage list(int page, int size, String status, String q) {
        if (page < 0
                || size < 1
                || size > 200
                || q.length() > 254
                || (!status.isEmpty()
                        && !List.of("PENDING", "APPROVED", "REJECTED").contains(status))) {
            throw new IllegalArgumentException("PAGE_INVALID");
        }
        String filter =
                """
                where (? = '' or status = ?)
                    and (? = '' or strpos(lower(name || ' ' || username || ' ' || email), lower(?)) > 0)
                """;
        List<Application> items =
                db.query(
                        "select "
                                + columns()
                                + " from registration_requests "
                                + filter
                                + " order by created_at desc, id desc limit ? offset ?",
                        this::map,
                        status,
                        status,
                        q,
                        q,
                        size,
                        (long) page * size);
        Long total =
                db.queryForObject(
                        "select count(*) from registration_requests " + filter,
                        Long.class,
                        status,
                        status,
                        q,
                        q);
        Long pending =
                db.queryForObject(
                        "select count(*) from registration_requests where status = 'PENDING'",
                        Long.class);
        return new ApplicationPage(items, page, size, total, pending);
    }

    @Transactional
    public void approve(long id, Approval value, String reviewer) {
        lockUsers();
        Application application = pending(id);
        if (value == null
                || value.role() == null
                || value.projectIds() == null
                || value.projectIds().isEmpty()
                || value.projectIds().size() > 200
                || value.projectIds().stream().anyMatch(p -> p == null || p.length() > 64)
                || value.projectIds().stream().distinct().count() != value.projectIds().size()
                || !Boolean.TRUE.equals(
                        db.queryForObject(
                                """
                                select exists (
                                    select 1 from app_roles
                                    where role_id = ? and enabled and base_role <> 'ADMIN'
                                )
                                """,
                                Boolean.class,
                                value.role()))) {
            throw new IllegalArgumentException("REGISTRATION_ASSIGNMENT_INVALID");
        }
        for (String project : value.projectIds()) {
            if (!Boolean.TRUE.equals(
                    db.queryForObject(
                            "select exists(select 1 from projects where project_id = ? and"
                                + " enabled)",
                            Boolean.class,
                            project))) {
                throw new IllegalArgumentException("PROJECT_NOT_FOUND");
            }
        }
        if (exists("app_users", application.username())) {
            throw new RegistrationException(HttpStatus.CONFLICT, "USERNAME_TAKEN");
        }
        db.update(
                """
                insert into app_users (username, password_hash, role, enabled)
                select username
                    ,password_hash
                    ,?
                    ,true
                from registration_requests
                where id = ?
                """,
                value.role(),
                id);
        for (String project : value.projectIds()) {
            db.update(
                    "insert into user_project_access (username, project_id) values (?, ?)",
                    application.username(),
                    project);
        }
        review(id, "APPROVED", reviewer, null);
    }

    @Transactional
    public void reject(long id, Rejection value, String reviewer) {
        pending(id);
        if (value == null
                || value.reason() == null
                || value.reason().isBlank()
                || value.reason().length() > 500) {
            throw new IllegalArgumentException("REJECTION_REASON_REQUIRED");
        }
        review(id, "REJECTED", reviewer, value.reason().trim());
    }

    private void review(long id, String status, String reviewer, String reason) {
        db.update(
                """
                update registration_requests
                set status = ?
                    ,reviewed_by = ?
                    ,reviewed_at = now()
                    ,updated_at = now()
                    ,rejection_reason = ?
                where id = ?
                """,
                status,
                reviewer,
                reason,
                id);
    }

    private Application pending(long id) {
        Application application = find(id, true);
        if (!"PENDING".equals(application.status())) {
            throw new RegistrationException(HttpStatus.CONFLICT, "REGISTRATION_STATE_CHANGED");
        }
        return application;
    }

    private void validate(Submission value) {
        if (value == null
                || value.username() == null
                || !value.username().matches("[A-Za-z0-9][A-Za-z0-9._@-]{1,79}")
                || value.name() == null
                || value.name().isBlank()
                || value.name().length() > 80
                || value.name().chars().anyMatch(Character::isISOControl)
                || value.email() == null
                || value.email().length() > 254
                || !value.email().matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+")) {
            throw new IllegalArgumentException("REGISTRATION_INVALID");
        }
        if (value.password() == null
                || value.password().length() < 12
                || value.password().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new IllegalArgumentException("PASSWORD_INVALID");
        }
    }

    private boolean exists(String table, String username) {
        // 테이블 이름은 내부 상수만 사용하며 사용자 입력은 바인딩
        return Boolean.TRUE.equals(
                db.queryForObject(
                        "select exists(select 1 from " + table + " where username = ?)",
                        Boolean.class,
                        username));
    }

    private void lockUsers() {
        db.execute("select pg_advisory_xact_lock(hashtext('hermes.user-administration'))");
    }

    private void remember(HttpServletRequest request, long id) {
        request.getSession().setAttribute(PROOF, new Proof(id, Instant.now().plusSeconds(1800)));
    }

    private long provenId(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session == null
                || !(session.getAttribute(PROOF) instanceof Proof proof)
                || !proof.expiresAt().isAfter(Instant.now())) {
            throw new RegistrationException(HttpStatus.UNAUTHORIZED, "REGISTRATION_PROOF_REQUIRED");
        }
        return proof.id();
    }

    private Application find(long id, boolean lock) {
        return db.queryForObject(
                "select "
                        + columns()
                        + " from registration_requests where id = ?"
                        + (lock ? " for update" : ""),
                this::map,
                id);
    }

    private String columns() {
        return "id, username, name, email, status, created_at, updated_at, reviewed_at,"
                   + " reviewed_by, rejection_reason";
    }

    private Application map(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        var reviewed = row.getTimestamp("reviewed_at");
        return new Application(
                row.getLong("id"),
                row.getString("username"),
                row.getString("name"),
                row.getString("email"),
                row.getString("status"),
                row.getTimestamp("created_at").toInstant(),
                row.getTimestamp("updated_at").toInstant(),
                reviewed == null ? null : reviewed.toInstant(),
                row.getString("reviewed_by"),
                row.getString("rejection_reason"));
    }

    private record Proof(long id, Instant expiresAt) implements java.io.Serializable {}

    public record Submission(String username, String name, String email, String password) {}

    public record Approval(String role, List<String> projectIds) {}

    public record Rejection(String reason) {}

    public record Application(
            long id,
            String username,
            String name,
            String email,
            String status,
            Instant createdAt,
            Instant updatedAt,
            Instant reviewedAt,
            String reviewedBy,
            String rejectionReason) {}

    public record ApplicationPage(
            List<Application> items, int page, int size, long total, long pendingCount) {}
}
