package com.monitoring.agent.incident;

import java.util.HashMap;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;

// 실제 점검 표본만 센다. Agent의 판정 주기나 화면 새로고침은 횟수에 포함하지 않는다.
final class TargetIncidentRules {
    private record Key(Object project, Object instance, Object id) {}
    private final Map<Key, Map<String, Object>> rules = new HashMap<>();

    TargetIncidentRules(JdbcTemplate db) {
        for (var r : db.queryForList("""
                select r.project_id,r.instance_id,coalesce(r.check_id,r.certificate_target_id::text) id,
                       r.enabled,r.failures,r.latency_ms,r.slow_count,r.expiry_days,
                       a.failed,a.slow,a.last_status,a.sample_time,c.invalid
                from incident_target_rules r
                left join lateral (
                    select count(*) filter(where n<=r.failures and raw='DOWN') failed,
                           count(*) filter(where n<=r.slow_count and raw<>'UNKNOWN'
                               and duration_ms>=r.latency_ms) slow,
                           max(raw) filter(where n=1) last_status,max(checked_at) sample_time
                    from (
                        select row_number() over(order by checked_at desc) n, checked_at,
                            coalesce(check_status,status) raw, duration_ms from check_result_samples
                        where project_id=r.project_id and instance_id=r.instance_id
                            and check_id=r.check_id and checked_at>=r.changed_at and r.enabled
                        order by checked_at desc limit greatest(r.failures,r.slow_count,1)
                    ) s
                ) a on true
                left join lateral (
                    select count(*) filter(where failed) invalid from (
                        select failed from certificate_rule_samples
                        where certificate_target_id=r.certificate_target_id and checked_at>=r.changed_at
                            and r.enabled order by checked_at desc limit coalesce(r.failures,0)
                    ) s
                ) c on true
                """)) {
            rules.put(new Key(r.get("project_id"), r.get("instance_id"), r.get("id")), r);
        }
    }

    boolean apply(Map<String, Object> row, boolean open) {
        boolean ssl = "CERTIFICATE".equals(row.get("kind"));
        boolean api = "CHECK".equals(row.get("kind")) && "API".equals(row.get("check_category"));
        if (!ssl && !api) {
            return true;
        }

        var key = new Key(row.get("project_id"), ssl ? null : row.get("instance_id"), row.get("subject_id"));
        var rule = rules.get(key);
        if (rule == null) {
            // 규칙이 없으면 신규 장애를 만들지 않고 이미 열린 건만 계속 추적한다.
            return open;
        }
        if (!Boolean.TRUE.equals(rule.get("enabled"))) {
            return false;
        }

        Integer failures = (Integer) rule.get("failures");
        Integer days = (Integer) rule.get("expiry_days");
        Integer latency = (Integer) rule.get("latency_ms");
        Integer count = (Integer) rule.get("slow_count");
        Object value = row.get("value");

        // 한 표본이 여러 조건을 충족하면 연속 실패 사유가 우선한다.
        if (api && !hasCurrentSample(rule, row)) {
            result(row, "UNKNOWN", null, null);
        } else if (failures != null
                && ((Number) rule.get(ssl ? "invalid" : "failed")).intValue() >= failures) {
            String reason = ssl ? "인증서 검증 실패 " : "API 점검 실패 ";
            result(row, "DOWN", reason + failures + "회 연속", null);
        } else if (days != null && value instanceof Number n && n.intValue() <= days) {
            result(row, "DOWN", "만료 " + days + "일 전부터", days);
        } else if (latency != null && ((Number) rule.get("slow")).intValue() >= count) {
            result(row, "DOWN", latency + " ms 이상 " + count + "회 연속", latency);
        } else {
            // 연속 횟수를 채우는 중인 표본을 복구로 처리하지 않는다.
            boolean pending = ssl ? value == null
                    : (failures != null && "DOWN".equals(rule.get("last_status")))
                            || (latency != null && (value == null || ((Number) value).longValue() >= latency));
            result(row, pending ? "UNKNOWN" : "UP", null, null);
        }
        return true;
    }

    private static boolean hasCurrentSample(Map<String, Object> rule, Map<String, Object> row) {
        Object time = rule.get("sample_time");
        return time != null && time.equals(row.get("observed_at"))
                && !"UNKNOWN".equals(rule.get("last_status"));
    }

    private static void result(
            Map<String, Object> row, String status, String reason, Integer limit) {
        row.put("rule_reason", reason);
        row.put("warning_value", null);
        row.put("critical_value", limit);
        row.put("status", status);
    }
}
