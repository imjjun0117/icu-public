package com.monitoring.agent.security;

import com.fasterxml.jackson.annotation.JsonInclude;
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
                            ,coalesce(m.route, target.route, '') as resolved_route
                            ,p.can_read and (m.target_id is null or (target.enabled and source.can_read)) as can_read
                            ,case
                                when m.target_id is not null
                                    and not coalesce(target.enabled and source.can_read, false) then false
                                when r.base_role = 'OPERATOR' or m.menu_id='api' then p.can_read
                                else p.can_write
                            end as can_write
                        from app_menus m
                        join role_menu_permissions p
                            on p.menu_id = m.menu_id
                            and p.role = ?
                        join app_roles r on r.role_id = p.role
                        left join app_menus target on target.menu_id = m.target_id
                        left join role_menu_permissions source
                            on source.menu_id = m.target_id and source.role = p.role
                        order by
                            m.sort_order
                            ,m.menu_id
                        """,
                        (rs, index) ->
                                new Menu(
                                        rs.getString("menu_id"),
                                        rs.getString("label"),
                                        rs.getString("resolved_route"),
                                        rs.getInt("sort_order"),
                                        rs.getBoolean("enabled"),
                                        "ADMIN".equals(role)
                                                || (rs.getBoolean("enabled") && rs.getBoolean("can_read")),
                                        "ADMIN".equals(role)
                                                || (rs.getBoolean("enabled")
                                                        && rs.getBoolean("can_write")),
                                        rs.getString("parent_id"),
                                        rs.getString("target_id")),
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
                                                writeSettings,
                                                null,
                                                null)
                                        : menu)
                .toList();
    }

    static boolean checkManagement(String path) {
        return path.startsWith("/api/v1/api-checks/")
                || path.matches("^/api/v1/projects/[^/]+/instances/[^/]+/api-requests(?:/.*)?$");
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
            return permissions.stream()
                    .anyMatch(menu -> menu.canRead() && !"notices".equals(menu.menuId())
                            && !menu.menuId().startsWith("nav_"));
        }
        if (path.matches("^/api/v1/projects/[^/]+/instances/[^/]+/xlog-settings$")) {
            return granted(permissions, "xlog", write)
                    || granted(permissions, "settings_projects", write);
        }
        if (path.matches("^/api/v1/projects/[^/]+/instances/[^/]+/collector-package$")) {
            return !write && granted(permissions, "settings_projects", false);
        }
        if (path.matches("^/api/v1/projects/[^/]+/instances/[^/]+/api-origins$")) {
            // Collector의 요청 대상 변경은 위에서 통과한 ADMIN만 허용한다.
            return !write && (granted(permissions, "settings_projects", false)
                    || granted(permissions, "api", false));
        }
        if (checkManagement(path)) {
            return granted(permissions, "api", false);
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
                || path.matches("^/api/v1/projects/[^/]+/incident-rules$")
                || path.matches("^/api/v1/projects/[^/]+/instances/[^/]+/thresholds/rules$")
                || (write
                        && path.matches(
                                "^/api/v1/projects/[^/]+/instances/[^/]+/thresholds(?:/.*)?$"))) {
            return "settings_thresholds";
        }
        if (write && path.startsWith("/api/v1/certificates") && !path.endsWith("/check")) {
            return "settings_certificates";
        }
        if (write && path.matches("^/api/v1/projects(?:/[^/]+)?$")) {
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
        if (path.equals("/api/v1/notices") || path.startsWith("/api/v1/notices/")) {
            return "notices";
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

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Menu(
            String menuId,
            String label,
            String route,
            int sortOrder,
            boolean enabled,
            boolean canRead,
            boolean canWrite,
            String parentId,
            String targetId) {}
}
