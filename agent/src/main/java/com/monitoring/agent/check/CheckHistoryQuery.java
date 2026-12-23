package com.monitoring.agent.check;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

// 점검별 최근 응답시간 이력 조회
@Component
final class CheckHistoryQuery {
    private final JdbcTemplate db;

    CheckHistoryQuery(JdbcTemplate db) {
        this.db = db;
    }

    void attach(List<Map<String, Object>> items) {
        Map<CheckKey, List<Map<String, Object>>> grouped = new LinkedHashMap<>();
        for (Map<String, Object> item : items) {
            grouped.put(key(item), new ArrayList<>());
        }
        if (grouped.isEmpty()) {
            return;
        }

        String placeholders = String.join(",", Collections.nCopies(grouped.size(), "(?,?,?)"));
        List<Object> arguments = new ArrayList<>();
        for (CheckKey key : grouped.keySet()) {
            arguments.add(key.projectId());
            arguments.add(key.instanceId());
            arguments.add(key.checkId());
        }
        List<Map<String, Object>> rows =
                db.queryForList(
                        """
            select s.project_id,s.instance_id,s.check_id,s.checked_at,s.duration_ms,coalesce(s.check_status,s.status) status,s.result_code,s.message
            from (values %s) as k(project_id,instance_id,check_id)
            cross join lateral (
              select * from check_result_samples r
              where (r.project_id,r.instance_id,r.check_id)=(k.project_id,k.instance_id,k.check_id)
                and r.checked_at>=now()-interval '7 days'
              order by r.checked_at desc limit 100
            ) s
            order by s.project_id,s.instance_id,s.check_id,s.checked_at desc
            """
                                .formatted(placeholders),
                        arguments.toArray());
        for (Map<String, Object> row : rows) {
            List<Map<String, Object>> history = grouped.get(key(row));
            if (history != null) {
                history.add(historyValue(row));
            }
        }
        for (Map<String, Object> item : items) {
            item.put("history", grouped.get(key(item)));
        }
    }

    private Map<String, Object> historyValue(Map<String, Object> row) {
        Map<String, Object> value = new LinkedHashMap<>(row);
        value.remove("project_id");
        value.remove("instance_id");
        value.remove("check_id");
        return value;
    }

    private CheckKey key(Map<String, Object> row) {
        return new CheckKey(
                (String) row.get("project_id"),
                (String) row.get("instance_id"),
                (String) row.get("check_id"));
    }

    private record CheckKey(String projectId, String instanceId, String checkId) {}
}
