package com.monitoring.agent.transport;

import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

// 프로젝트 접근 권한이 적용된 연결 설정 및 저장 결과 조회
@RestController
@RequestMapping("/api/v1/projects/{projectId}")
public final class TransportController {
    private final JdbcTemplate db;
    private final CollectorTransportHub hub;
    private final ObjectMapper json;

    public TransportController(JdbcTemplate db, CollectorTransportHub hub, ObjectMapper json) {
        this.db = db;
        this.hub = hub;
        this.json = json;
    }

    @GetMapping("/instances/{instanceId}/xlog-settings")
    public Map<String, Object> xlog(
            @PathVariable("projectId") String projectId,
            @PathVariable("instanceId") String instanceId) {
        var rows = db.queryForList(
                """
                select i.xlog_enabled as enabled, i.xlog_exclusions::text as exclusions,
                    i.xlog_keep_errors as keep_errors, p.display_name as project_name,
                    i.display_name as instance_name
                from instances i join projects p using(project_id)
                where project_id = ? and instance_id = ?
                """, projectId, instanceId);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "INSTANCE_NOT_FOUND");
        }
        var row = rows.getFirst();
        row.put("exclusions", json.readTree(row.get("exclusions").toString()));
        row.put("support", hub.xlogSupport(projectId, instanceId));
        return row;
    }

    @PutMapping("/instances/{instanceId}/xlog-settings")
    public Map<String, Object> xlog(
            @PathVariable("projectId") String projectId,
            @PathVariable("instanceId") String instanceId,
            @RequestBody XlogSettings value) {
        if (value.enabled == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "ENABLED_REQUIRED");
        }
        String exclusions = null;
        if (value.exclusions != null || value.keep_errors != null) {
            if (value.exclusions == null || value.keep_errors == null
                    || value.exclusions.size() > 100
                    || value.exclusions.stream().anyMatch(TransportController::invalidPattern)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_XLOG_PATTERN");
            }
            exclusions = json.writeValueAsString(value.exclusions.stream().distinct().toList());
            // 기존 Collector의 configure 메시지 상한은 16 KiB다.
            if (exclusions.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 12000) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "XLOG_PATTERNS_TOO_LARGE");
            }
            if (!"SUPPORTED".equals(hub.xlogSupport(projectId, instanceId))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "XLOG_FILTER_UNAVAILABLE");
            }
        }
        if (db.update(
                """
                update instances set xlog_enabled = ?,
                    xlog_exclusions = coalesce(?::jsonb, xlog_exclusions),
                    xlog_keep_errors = coalesce(?, xlog_keep_errors), updated_at = now()
                where project_id = ? and instance_id = ?
                """, value.enabled, exclusions, value.keep_errors, projectId, instanceId) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "INSTANCE_NOT_FOUND");
        }
        // 감사 기록까지 커밋된 설정만 연결 중인 Collector에 전달한다.
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                hub.refreshXlog(projectId, instanceId);
            }
        });
        return xlog(projectId, instanceId);
    }

    private static boolean invalidPattern(String pattern) {
        return pattern == null || pattern.isEmpty() || pattern.length() > 512
                || !(pattern.startsWith("/") || pattern.startsWith("*"))
                || pattern.contains("?") || pattern.contains("#")
                || pattern.chars().anyMatch(c -> Character.isWhitespace(c) || Character.isISOControl(c));
    }

    @GetMapping("/instances/{instanceId}/connection")
    public Map<String, Object> status(
            @PathVariable("projectId") String projectId, @PathVariable("instanceId") String instanceId) {
        return hub.status(projectId, instanceId);
    }

    @PostMapping("/instances/{instanceId}/connection/start")
    public Map<String, Object> start(
            @PathVariable("projectId") String projectId, @PathVariable("instanceId") String instanceId) throws Exception {
        return hub.startManually(projectId, instanceId);
    }

    @PostMapping("/instances/{instanceId}/connection/stop")
    public Map<String, Object> stop(
            @PathVariable("projectId") String projectId, @PathVariable("instanceId") String instanceId) {
        return hub.stopManually(projectId, instanceId);
    }

    @GetMapping("/instances/{instanceId}/events")
    public Map<String, Object> events(
            @PathVariable("projectId") String projectId,
            @PathVariable("instanceId") String instanceId,
            @RequestParam(name = "kind", defaultValue = "XLOG") String kind,
            @RequestParam(name = "beforeId", defaultValue = "0") long beforeId) {
        if (!"XLOG".equals(kind) && !"LOG".equals(kind)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_EVENT_KIND");
        }
        if ("LOG".equals(kind)
                && SecurityContextHolder.getContext().getAuthentication().getAuthorities().stream()
                        .noneMatch(
                                authority ->
                                        List.of("ROLE_ADMIN", "ROLE_OPERATOR")
                                                .contains(authority.getAuthority()))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
        }
        hub.status(projectId, instanceId);
        List<Map<String, Object>> items =
                db.query(
                        """
                select id
                    ,received_at
                    ,payload::text
                from collector_events
                where project_id = ?
                    and instance_id = ?
                    and kind = ?
                    and (? = 0 or id < ?)
                order by id desc
                limit 100
                """,
                        (rs, index) ->
                                Map.of(
                                        "id", rs.getLong("id"),
                                        "received_at",
                                                rs.getTimestamp("received_at")
                                                        .toInstant()
                                                        .toString(),
                                        "payload", json.readTree(rs.getString("payload"))),
                        projectId,
                        instanceId,
                        kind,
                        beforeId,
                        beforeId);
        return Map.of("items", items);
    }

    public record XlogSettings(Boolean enabled, List<String> exclusions, Boolean keep_errors) {}

}
