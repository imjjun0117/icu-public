package com.monitoring.agent.security;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

// DB 메뉴 권한과 기존 프로젝트 접근 범위 함께 적용
@Service
public class MenuAccess {
    private final JdbcTemplate db;

    public MenuAccess(JdbcTemplate db) {
        this.db = db;
    }

    public List<Menu> menus(String role) {
        List<Menu> result =
                db.query(
                        """
                        select
                            m.*
                            ,p.can_read
                            ,case
                                when r.base_role = 'OPERATOR' then p.can_read
                                else p.can_write
                            end as can_write
                        from app_menus m
                        join role_menu_permissions p
                            on p.menu_id = m.menu_id
                            and p.role = ?
                        join app_roles r on r.role_id = p.role
                        order by
                            m.sort_order
                            ,m.menu_id
                        """,
                        (rs, index) ->
                                new Menu(
                                        rs.getString("menu_id"),
                                        rs.getString("label"),
                                        rs.getString("route"),
                                        rs.getInt("sort_order"),
                                        rs.getBoolean("enabled"),
                                        "ADMIN".equals(role)
                                                || (rs.getBoolean("enabled") && rs.getBoolean("can_read")),
                                        "ADMIN".equals(role)
                                                || (rs.getBoolean("enabled")
                                                        && rs.getBoolean("can_write"))),
                        role);
        if (result.stream().noneMatch(menu -> menu.menuId().startsWith("settings_"))) {
            return result;
        }
        boolean readSettings =
                result.stream()
                        .anyMatch(menu -> menu.menuId().startsWith("settings_") && menu.canRead());
        boolean writeSettings =
                result.stream()
                        .anyMatch(menu -> menu.menuId().startsWith("settings_") && menu.canWrite());
        return result.stream()
                .map(
                        menu ->
                                "settings".equals(menu.menuId())
                                        ? new Menu(
                                                menu.menuId(),
                                                menu.label(),
                                                menu.route(),
                                                menu.sortOrder(),
                                                menu.enabled(),
                                                readSettings,
                                                writeSettings)
                                        : menu)
                .toList();
    }

    public boolean allowed(String path, String role, boolean write) {
        if ("ADMIN".equals(role) || path.startsWith("/api/v1/session/")) {
            return true;
        }
        List<Menu> permissions = menus(role);
        // 프로젝트 선택 목록은 담당 프로젝트 범위가 적용된 공통 조회
        if (!write
                && ("/api/v1/projects".equals(path)
                        || path.matches("^/api/v1/projects/[^/]+/instances$"))) {
            return permissions.stream().anyMatch(Menu::canRead);
        }
        String menu = menuFor(path, write);
        if (menu == null) {
            return false;
        }
        if (granted(permissions, menu, write)) {
            return true;
        }
        // 설정 화면도 관제와 같은 조회 API를 사용하며 변경 권한은 별도로 검사
        if (!write && "projects".equals(menu)) {
            return granted(permissions, "settings_projects", false)
                    || granted(permissions, "settings_instances", false);
        }
        return !write
                && "certificates".equals(menu)
                && granted(permissions, "settings_certificates", false);
    }

    private String menuFor(String path, boolean write) {
        if (path.startsWith("/api/v1/settings/smtp")) {
            return "settings_smtp";
        }
        if (path.startsWith("/api/v1/settings/thresholds")
                || (write
                        && path.matches(
                                "^/api/v1/projects/[^/]+/instances/[^/]+/thresholds(?:/.*)?$"))) {
            return "settings_thresholds";
        }
        if (write && path.startsWith("/api/v1/certificates") && !path.endsWith("/check")) {
            return "settings_certificates";
        }
        if (write
                && (path.matches("^/api/v1/projects(?:/[^/]+)?$")
                        || path.matches("^/api/v1/projects/[^/]+/xlog-settings$"))) {
            return "settings_projects";
        }
        if (write
                && (path.matches("^/api/v1/projects/[^/]+/instances(?:/[^/]+)?$")
                        || path.matches(
                                "^/api/v1/projects/[^/]+/instances/[^/]+/(?:test|connection(?:/.*)?)$"))) {
            return "settings_instances";
        }
        if (path.startsWith("/api/v1/incidents")) {
            return "incidents";
        }
        if (path.startsWith("/api/v1/dashboard")) {
            return "dashboard";
        }
        if (path.startsWith("/api/v1/xlog")) {
            return "xlog";
        }
        if (path.startsWith("/api/v1/api-checks")) {
            return "api";
        }
        if (path.startsWith("/api/v1/certificates")) {
            return "certificates";
        }
        if (path.startsWith("/api/v1/settings")) {
            return "settings";
        }
        if (path.matches("^/api/v1/projects/[^/]+/instances/[^/]+/logs(?:/.*)?$")) {
            return "logs";
        }
        return path.startsWith("/api/v1/projects") ? "projects" : null;
    }

    private boolean granted(List<Menu> permissions, String menu, boolean write) {
        return permissions.stream()
                .anyMatch(
                        item ->
                                item.menuId().equals(menu)
                                        && item.canRead()
                                        && (!write || item.canWrite()));
    }

    public record Menu(
            String menuId,
            String label,
            String route,
            int sortOrder,
            boolean enabled,
            boolean canRead,
            boolean canWrite) {}
}
