package com.monitoring.agent.security;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

// 메뉴 표시 설정과 역할별 메뉴 사용 권한 관리
@RestController
@RequestMapping("/api/v1/settings")
public class MenuAdminController {
    private final JdbcTemplate db;
    private final MenuAccess access;

    public MenuAdminController(JdbcTemplate db, MenuAccess access) {
        this.db = db;
        this.access = access;
    }

    @GetMapping("/menus")
    List<MenuAccess.Menu> menus() {
        requireAdmin();
        return access.menus("ADMIN");
    }

    @PostMapping("/menus")
    @Transactional
    MenuAccess.Menu createMenu(@RequestBody MenuCreate value) {
        requireAdmin();
        validateLabel(value.label());
        List<MenuAccess.Menu> menus = access.menus("ADMIN");
        if (value.roles() == null
                || (value.targetId() != null && menus.stream().noneMatch(m ->
                        m.menuId().equals(value.targetId()) && !m.menuId().startsWith("nav_")
                                && !"settings".equals(m.menuId())))
                || (value.parentId() != null && menus.stream().noneMatch(m ->
                        m.menuId().equals(value.parentId()) && !m.menuId().startsWith("settings_")
                                && m.targetId() == null))) {
            throw new IllegalArgumentException("MENU_INVALID");
        }
        String id = "nav_" + UUID.randomUUID().toString().replace("-", "").substring(0, 28);
        db.update("""
                insert into app_menus(menu_id,label,sort_order,enabled,parent_id,target_id)
                values (?,?,999,?,?,?)
                """, id, value.label().strip(), value.enabled(), value.parentId(), value.targetId());
        db.update("""
                insert into role_menu_permissions(role,menu_id,can_read,can_write)
                select role_id,?,role_id='ADMIN',role_id='ADMIN' from app_roles where role_id <> 'VIEWER'
                """, id);
        setVisibility(id, value.roles());
        move(id, value.position());
        return access.menus("ADMIN").stream().filter(m -> m.menuId().equals(id)).findFirst().orElseThrow();
    }

    private void validateLabel(String label) {
        if (label == null || label.isBlank() || label.length() > 60
                || label.chars().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("MENU_INVALID");
        }
    }

    @PutMapping("/menus/{menuId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void updateMenu(@PathVariable("menuId") String menuId, @RequestBody MenuWrite value) {
        requireAdmin();
        validateLabel(value.label());
        if (value.sortOrder() < 0 || value.sortOrder() > 999
                || ("settings".equals(menuId) && !value.enabled())) {
            throw new IllegalArgumentException("MENU_INVALID");
        }
        if (db.update(
                        "update app_menus set label=?,sort_order=?,enabled=? where menu_id=?",
                        value.label().strip(),
                        value.sortOrder(),
                        value.enabled(),
                        menuId)
                != 1) {
            throw new IllegalArgumentException("MENU_INVALID");
        }
        if (value.roles() != null) {
            setVisibility(menuId, value.roles());
        }
        if (value.position() != null) {
            move(menuId, value.position());
        }
    }

    private void setVisibility(String id, List<String> roles) {
        // 바로가기 표시만 변경한다. 원본 화면 권한은 역할 관리에서만 변경한다.
        if (!id.startsWith("nav_") || !db.queryForList(
                "select role_id from app_roles where role_id <> 'VIEWER'", String.class).containsAll(roles)) {
            throw new IllegalArgumentException("MENU_INVALID");
        }
        for (String role : db.queryForList(
                "select role from role_menu_permissions where menu_id=? and role <> 'ADMIN'",
                String.class, id)) {
            db.update("""
                    update role_menu_permissions p set can_read=?,can_write=(? and r.base_role='OPERATOR')
                    from app_roles r where p.role=r.role_id and p.role=? and p.menu_id=?
                    """, roles.contains(role), roles.contains(role), role, id);
        }
    }

    private void move(String id, int position) {
        List<String> siblings = db.queryForList("""
                select menu_id from app_menus
                where parent_id is not distinct from (select parent_id from app_menus where menu_id=?)
                    and left(menu_id,9) <> 'settings_'
                order by sort_order,menu_id for update
                """, String.class, id);
        if (position < 0 || position >= siblings.size() || siblings.size() > 1000 || !siblings.remove(id)) {
            throw new IllegalArgumentException("MENU_INVALID");
        }
        siblings.add(position, id);
        for (int i = 0; i < siblings.size(); i++) {
            db.update("update app_menus set sort_order=? where menu_id=? and sort_order<>?",
                    i, siblings.get(i), i);
        }
    }

    @GetMapping("/permissions")
    List<Map<String, Object>> permissions() {
        requireAdmin();
        return db.queryForList(
                """
                select p.role,p.menu_id as "menuId",m.label,p.can_read as "canRead",
                p.can_write as "canWrite" from role_menu_permissions p
                join app_menus m on m.menu_id=p.menu_id order by p.role,m.sort_order,m.menu_id
                """);
    }

    @PutMapping("/permissions/{role}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void updatePermissions(
            @PathVariable("role") String role, @RequestBody List<PermissionWrite> values) {
        requireAdmin();
        String baseRole =
                db.queryForObject(
                        "select base_role from app_roles where role_id=?", String.class, role);
        if ("VIEWER".equals(role) || !List.of("OPERATOR", "VIEWER").contains(baseRole)
                || values == null
                || values.stream().anyMatch(java.util.Objects::isNull)
                || values.size() != access.menus(role).size()
                || values.stream().map(PermissionWrite::menuId).distinct().count()
                        != values.size()) {
            throw new IllegalArgumentException("PERMISSION_INVALID");
        }
        for (PermissionWrite value : values) {
            if ((value.canWrite() && !value.canRead())
                    || ("VIEWER".equals(baseRole) && value.canWrite())) {
                throw new IllegalArgumentException("PERMISSION_INVALID");
            }
            if (db.update(
                            """
                            update role_menu_permissions
                            set
                                can_read = ?
                                ,can_write = ?
                            where
                                role = ?
                                and menu_id = ?
                            """,
                            value.canRead(),
                            value.canRead() && "OPERATOR".equals(baseRole),
                            role,
                            value.menuId())
                    != 1) {
                throw new IllegalArgumentException("PERMISSION_INVALID");
            }
        }
    }

    private void requireAdmin() {
        if (!ProjectAccess.hasRole("ADMIN")) {
            throw new AccessDeniedException("FORBIDDEN");
        }
    }

    public record MenuWrite(String label, int sortOrder, boolean enabled, Integer position, List<String> roles) {}

    public record MenuCreate(String label, boolean enabled, int position, String parentId,
            String targetId, List<String> roles) {}

    public record PermissionWrite(String menuId, boolean canRead, boolean canWrite) {}
}
