package com.monitoring.agent.incident;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;

// 인스턴스에서 처음 저장하기 전에는 기존 판정 방식을 유지한다.
final class ResourceIncidentRules {
    private record Key(String project, String instance, String metric) {}

    private record Rule(boolean enabled, Double percent, int seconds, int gap,
                        Instant changed, Instant seen) {}

    private final Map<Key, Rule> rules = new HashMap<>();
    private final JdbcTemplate db;
    private final Instant now = Instant.now();

    ResourceIncidentRules(JdbcTemplate db) {
        this.db = db;
        db.query("""
                select r.*, i.poll_interval_seconds, i.last_seen_at
                from instance_incident_rules r join instances i using(project_id,instance_id)
                where i.enabled
                """, rs -> {
            var key = new Key(rs.getString("project_id"), rs.getString("instance_id"),
                    rs.getString("metric_key"));
            var seen = rs.getTimestamp("last_seen_at");
            rules.put(key, new Rule(rs.getBoolean("enabled"),
                    rs.getObject("threshold_percent") instanceof Number n ? n.doubleValue() : null,
                    rs.getInt("duration_minutes") * 60,
                    Math.max(60, rs.getInt("poll_interval_seconds") * 3),
                    rs.getTimestamp("changed_at").toInstant(), seen == null ? null : seen.toInstant()));
        });
    }

    boolean apply(Map<String, Object> observation, boolean alreadyOpen) {
        boolean collection = "COLLECTION".equals(observation.get("kind"));
        if (!collection && !"METRIC".equals(observation.get("kind"))) {
            return true;
        }
        var key = new Key((String) observation.get("project_id"), (String) observation.get("instance_id"),
                collection ? "COLLECTION" : (String) observation.get("metric_key"));
        Rule rule = rules.get(key);
        if (rule == null) {
            return true;
        }
        if (!rule.enabled()) {
            return false;
        }
        observation.put("warning_value", null);
        observation.put("critical_value", collection ? null : rule.percent() / 100);
        observation.put("duration_minutes", rule.seconds() / 60);
        String status;
        if (rule.seen() == null) {
            status = "UNKNOWN";
        } else if (collection) {
            Instant since = rule.seen().isAfter(rule.changed()) ? rule.seen() : rule.changed();
            status = since.plusSeconds(rule.seconds()).isAfter(now) ? "UP" : "DOWN";
        } else if (rule.seen().plusSeconds(rule.gap()).isBefore(now)
                || !(observation.get("value") instanceof Number value)) {
            status = "UNKNOWN";
        } else if (value.doubleValue() < rule.percent() / 100) {
            status = "UP";
        } else {
            status = alreadyOpen || sustained(key, rule, observation.get("subject_id")) ? "DOWN" : "UP";
        }
        observation.put("status", status);
        return true;
    }

    // 스케줄러가 사이에 놓친 정상 표본이나 수집 공백이 있으면 지속 시간에서 제외한다.
    private boolean sustained(Key key, Rule rule, Object subject) {
        Instant start = rule.seen().minusSeconds(rule.seconds());
        if (start.isBefore(rule.changed())) {
            return false;
        }
        String source = switch (key.metric()) {
            case "SYSTEM_CPU" -> "system_cpu_ratio as ratio from instance_metric_samples";
            case "PHYSICAL_MEMORY" -> "physical_memory_used_bytes::numeric/nullif(physical_memory_total_bytes,0) as ratio from instance_metric_samples";
            case "JVM_HEAP" -> "heap_used_bytes::numeric/nullif(heap_max_bytes,0) as ratio from instance_metric_samples";
            case "DISK" -> "used_bytes::numeric/nullif(total_bytes,0) as ratio from disk_samples";
            case "DB_POOL" -> "active::numeric/nullif(max_size,0) as ratio from db_pool_samples";
            default -> throw new IllegalArgumentException("INCIDENT_RULE_INVALID");
        };
        String filter = switch (key.metric()) {
            case "DISK" -> "path_id = ?";
            case "DB_POOL" -> "pool_id = ?";
            default -> "?::text is null";
        };
        return Boolean.TRUE.equals(db.queryForObject("""
                with samples as (
                    select sampled_at, %s
                    where project_id=? and instance_id=? and %s
                        and sampled_at between greatest(?::timestamptz, ?::timestamptz) and ?
                ), windowed as (
                    select *, lag(sampled_at) over (order by sampled_at) as previous
                    from samples where sampled_at >= coalesce(
                        (select max(sampled_at) from samples where sampled_at <= ?), 'infinity')
                )
                select count(*) > 1 and max(sampled_at) = ?
                    and bool_and(coalesce(ratio * 100 >= ?, false))
                    and bool_and(sampled_at - previous <= ? * interval '1 second')
                from windowed
                """.formatted(source, filter), Boolean.class, key.project(), key.instance(), subject,
                Timestamp.from(start.minusSeconds(rule.gap())), Timestamp.from(rule.changed()),
                Timestamp.from(rule.seen()), Timestamp.from(start), Timestamp.from(rule.seen()),
                rule.percent(), rule.gap()));
    }
}
