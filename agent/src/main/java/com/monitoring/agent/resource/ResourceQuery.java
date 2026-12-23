package com.monitoring.agent.resource;

import com.monitoring.agent.metric.ResourceHistory;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

// 최신 자원 사용량과 기간별 이력 조회
@Component
public final class ResourceQuery {
    private final ResourceHistoryQuery history;
    private final JdbcTemplate db;

    ResourceQuery(JdbcTemplate db) {
        this.db = db;
        this.history = new ResourceHistoryQuery(db);
    }

    Map<String, Object> resources(
            String projectId, String instanceId, String period, int maxPoints) {
        Duration duration = duration(period);
        validatePoints(maxPoints);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put(
                "latest",
                one(
                        """
                        select
                            project_id
                            ,instance_id
                            ,central_received_at
                            ,agent_observed_at
                            ,status
                            ,status_reason
                            ,pid
                            ,jvm_start_time
                            ,uptime_ms
                            ,system_cpu_ratio
                            ,process_cpu_ratio
                            ,heap_used_bytes
                            ,heap_max_bytes
                            ,non_heap_used_bytes
                            ,thread_live_count
                            ,thread_peak_count
                            ,gc_count
                            ,gc_time_ms
                            ,physical_memory_used_bytes
                            ,physical_memory_total_bytes
                            ,extra_json ->> 'memory_basis' as memory_basis
                            ,extra_json ->> 'memory_basis_changed_at' as memory_basis_changed_at
                            ,(extra_json ->> 'swap_used_bytes')::bigint as swap_used_bytes
                            ,(extra_json ->> 'swap_total_bytes')::bigint as swap_total_bytes
                            ,extra_json ->> 'java_version' as java_version
                        from instance_snapshot_latest
                        where
                            project_id = ?
                            and instance_id = ?
                        """,
                        projectId,
                        instanceId));
        result.put(
                "history",
                history.read(ResourceHistory.INSTANCE, projectId, instanceId, duration, maxPoints));
        result.put(
                "disks",
                db.queryForList(
                        """
            select * from disk_latest
            where project_id=? and instance_id=? order by path_id
            """,
                        projectId,
                        instanceId));
        result.put(
                "disk_history",
                history.read(ResourceHistory.DISK, projectId, instanceId, duration, maxPoints));
        result.put("stale", stale(projectId, instanceId));
        return result;
    }

    Map<String, Object> pools(String projectId, String instanceId, String period, int maxPoints) {
        Duration duration = duration(period);
        validatePoints(maxPoints);
        return Map.of(
                "items",
                        db.queryForList(
                                """
                select * from db_pool_latest
                where project_id=? and instance_id=? order by pool_id
                """,
                                projectId,
                                instanceId),
                "history", history.read(ResourceHistory.POOL, projectId, instanceId, duration, maxPoints),
                "stale", stale(projectId, instanceId));
    }

    // 설정된 수집 주기에 비해 마지막 성공 결과가 오래됐는지 확인
    private boolean stale(String projectId, String instanceId) {
        Boolean value =
                db.queryForObject(
                        """
            select coalesce(l.central_received_at < now()-
              (greatest(i.poll_interval_seconds::bigint*3,60)*interval '1 second'),true)
            from instances i
            left join instance_snapshot_latest l using(project_id,instance_id)
            where i.project_id=? and i.instance_id=?
            """,
                        Boolean.class,
                        projectId,
                        instanceId);
        return Boolean.TRUE.equals(value);
    }

    private Map<String, Object> one(String sql, Object... arguments) {
        List<Map<String, Object>> rows = db.queryForList(sql, arguments);
        return rows.isEmpty() ? Map.of() : rows.get(0);
    }

    public static Duration duration(String period) {
        return switch (period) {
            case "5m" -> Duration.ofMinutes(5);
            case "15m" -> Duration.ofMinutes(15);
            case "1h" -> Duration.ofHours(1);
            case "24h" -> Duration.ofHours(24);
            case "7d" -> Duration.ofDays(7);
            case "30d" -> Duration.ofDays(30);
            case "365d" -> Duration.ofDays(365);
            default -> throw new IllegalArgumentException("PERIOD_INVALID");
        };
    }

    private void validatePoints(int maxPoints) {
        if (maxPoints < 1 || maxPoints > 20000) {
            throw new IllegalArgumentException("POINTS_INVALID");
        }
    }
}
