package com.monitoring.agent.resource;

import com.monitoring.agent.metric.ResourceHistory;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;

final class ResourceHistoryQuery {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final JdbcTemplate db;

    ResourceHistoryQuery(JdbcTemplate db) {
        this.db = db;
    }

    // 전체 조회 기간에서 디스크·풀별 표시 개수를 제한하여 이력 조회
    List<Map<String, Object>> read(
            ResourceHistory source, String projectId, String instanceId, Duration period, int maxPoints) {
        String partition = source.subject == null ? "" : source.subject + ",";
        String columns = source.rawColumns();
        // 하루는 실제 수집 시각과 값을 유지하고 디스크·풀별 응답 크기 제한
        if (period.compareTo(Duration.ofDays(1)) <= 0) {
            String identity =
                    partition.isEmpty() ? "" : "partition by " + partition.replace(",", "");
            return db.queryForList(
                    """
                    select %s
                    from (
                        select
                            samples.*
                            ,row_number() over (%s order by sampled_at desc) as history_position
                        from %s samples
                        where
                            project_id = ?
                            and instance_id = ?
                            and sampled_at >= now() - (? * interval '1 second')
                            and sampled_at <= now()
                    ) history
                    where history_position <= ?
                    order by %s sampled_at
                    """
                            .formatted(columns, identity, source.table, partition),
                    projectId,
                    instanceId,
                    period.toSeconds(),
                    maxPoints);
        }

        return buckets(source, projectId, instanceId, period, maxPoints);
    }

    // 보관 단위보다 큰 구간은 30분 또는 서울 자정 경계에 맞춘다.
    private static long bucketMinutes(Duration period, int maxPoints) {
        if (maxPoints == 1) return period.toMinutes();
        long minimum = Math.ceilDiv(period.toMinutes(), maxPoints - 1);
        long unit = period.toDays() > 30 ? 1440 : period.toDays() > 7 ? 30 : 1;
        return Math.ceilDiv(minimum, unit) * unit;
    }

    private List<Map<String, Object>> buckets(
            ResourceHistory source, String project, String instance, Duration period, int maxPoints) {
        long minutes = bucketMinutes(period, maxPoints);
        String bucket = maxPoints == 1 ? "now() - interval '" + minutes + " minutes'"
                : "date_bin(interval '" + minutes + " minutes', sampled_at, timestamptz '2000-01-01 00:00+09')";
        String subject = source.subject == null ? "''::text" : source.subject;
        String recent = """
            with raw as (
                select project_id,instance_id,%1$s as subject_id,sampled_at,%2$s as bucket,%3$s
                from %4$s
                where project_id=? and instance_id=? and not rolled_up
                  and sampled_at between now() - (? * interval '1 second') and now()
            ), recent as (
                select project_id,instance_id,subject_id,bucket,max(sampled_at) sampled_at,
                       count(*) samples,jsonb_build_object(%5$s) stats
                from raw group by project_id,instance_id,subject_id,bucket
            )
            """.formatted(subject, bucket, source.sampleValues(), source.table, source.bucketStats());

        // 7일 이내에는 원본만 남아 있으므로 보관 이력 병합 비용을 피한다.
        boolean archived = period.toDays() > 7;
        String sql = recent + (archived ? mergeArchive(bucket) : "") + """
            select %s, jsonb_build_object('minutes',?,'samples',samples,'stats',stats)::text as rollup
            from %s order by subject_id,sampled_at
            """.formatted(source.averageColumns(), archived ? "combined" : "recent");
        var rows = archived
                ? db.queryForList(sql, project, instance, period.toSeconds(),
                        project, instance, source.table, period.toSeconds(), minutes)
                : db.queryForList(sql, project, instance, period.toSeconds(), minutes);
        for (var row : rows) {
            row.put("rollup", JSON.readTree((String) row.get("rollup")));
        }
        return rows;
    }

    // 보관 경계에 걸친 구간만 풀어서 병합한다. 평균의 가중치는 지표별 유효 표본 수다.
    private static String mergeArchive(String bucket) {
        return """
            , parts as (
                select * from recent
                union all
                select project_id,instance_id,subject_id,%s,sampled_at,sample_count,stats
                from resource_rollups where project_id=? and instance_id=? and source_table=?
                  and sampled_at between now() - (? * interval '1 second') and now()
            ), marked as (
                select *,count(*) over (partition by subject_id,bucket) as pieces from parts
            ), combined as (
                select project_id,instance_id,subject_id,sampled_at,samples,stats
                from marked where pieces=1
                union all
                select project_id,instance_id,subject_id,max(sampled_at),max(samples),
                       jsonb_object_agg(metric,jsonb_build_object(
                           'count',n,'sum',total,'avg',total/nullif(n,0),
                           'min',low,'max',high,'max_at',peak))
                from (
                    select project_id,instance_id,subject_id,bucket,metric,max(sampled_at) sampled_at,
                           sum(samples) samples,sum((v->>'count')::bigint) n,sum((v->>'sum')::numeric) total,
                           min((v->>'min')::numeric) low,max((v->>'max')::numeric) high,
                           (array_agg(v->>'max_at' order by (v->>'max')::numeric desc nulls last,sampled_at))[1] peak
                    from marked cross join lateral jsonb_each(stats) as m(metric,v)
                    where pieces>1 group by project_id,instance_id,subject_id,bucket,metric
                ) merged group by project_id,instance_id,subject_id,bucket
            )
            """.formatted(bucket);
    }
}
