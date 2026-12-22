package com.monitoring.agent.security;

import java.util.HashMap;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

// 접근 및 설정 변경 이력 조회
@RestController
@RequestMapping("/api/v1/settings/audit")
public final class AuditController {
    private final JdbcTemplate db;
    private final ObjectMapper json;

    AuditController(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    record AuditPage(
            List<Map<String, Object>> items, int page, int size, long total, Map<String, Long> counts) {}

    @GetMapping
    AuditPage list(
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "50") int size,
            @RequestParam(name = "project", required = false) String project,
            @RequestParam(name = "actor", required = false) String actor,
            @RequestParam(name = "kind", defaultValue = "all") String kind,
            @RequestParam(name = "days", required = false) Integer days,
            @RequestParam(name = "outcome", required = false) String outcome,
            @RequestParam(name = "q", defaultValue = "") String search,
            @RequestParam(name = "ascending", defaultValue = "false") boolean ascending) {
        if (page < 0 || size < 1 || size > 200) {
            throw new IllegalArgumentException("PAGE_INVALID");
        }
        List<Object> args = new ArrayList<>();
        String where = " where true";
        if (project != null && !project.isBlank()) {
            where += " and project_id=?";
            args.add(project);
        }
        if (actor != null && !actor.isBlank()) {
            where += " and actor=?";
            args.add(actor);
        }
        if (days != null) {
            if (days < 1 || days > 30) {
                throw new IllegalArgumentException("AUDIT_PERIOD_INVALID");
            }
            where +=
                    " and occurred_at >= (date_trunc('day',now() at time zone 'Asia/Seoul')"
                            + " - ? * interval '1 day') at time zone 'Asia/Seoul'";
            args.add(days - 1);
        }
        if (outcome != null && !outcome.isBlank()) {
            where += " and outcome=?";
            args.add(outcome);
        }
        if (!search.isBlank()) {
            if (search.length() > 500) {
                throw new IllegalArgumentException("AUDIT_SEARCH_INVALID");
            }
            where +=
                    " and strpos(lower(concat_ws(' ',actor,target_id,after_values->>'display_name',"
                            + "before_values->>'display_name',after_values->>'hostname',"
                            + "before_values->>'hostname',after_values->>'name',before_values->>'name')),"
                            + "lower(?))>0";
            args.add(search.strip());
        }
        String category =
                "case entity_type when 'LOG_VIEW' then 'logs' when 'REQUEST' then 'requests'"
                        + " else 'changes' end";
        Map<String, Long> counts =
                new HashMap<>(Map.of("logs", 0L, "requests", 0L, "changes", 0L, "all", 0L));
        if (!counts.containsKey(kind)) {
            throw new IllegalArgumentException("AUDIT_KIND_INVALID");
        }
        db.query(
                "select " + category + ",count(*) from audit_log" + where + " group by 1",
                rs -> {
                    counts.put(rs.getString(1), rs.getLong(2));
                    counts.merge("all", rs.getLong(2), Long::sum);
                },
                args.toArray());
        if (!"all".equals(kind)) {
            where += " and " + category + "=?";
            args.add(kind);
        }
        String order =
                ascending
                        ? " order by occurred_at,audit_id"
                        : " order by occurred_at desc,audit_id desc";
        args.add(size);
        args.add((long) page * size);
        var items =
                db.queryForList(
                        "select audit_id,occurred_at,actor,action,entity_type,project_id,target_id,outcome,before_values::text,after_values::text from audit_log"
                                + where
                                + order
                                + " limit ? offset ?",
                        args.toArray());
        for (var item : items) {
            for (String key : List.of("before_values", "after_values")) {
                Object raw = item.get(key);
                item.put(key, raw == null ? null : json.readTree(raw.toString()));
            }
        }
        return new AuditPage(items, page, size, counts.get(kind), counts);
    }
}
