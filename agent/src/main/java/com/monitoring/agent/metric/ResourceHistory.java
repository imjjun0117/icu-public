package com.monitoring.agent.metric;

import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.Stream;

// 집계와 이력 조회에서 같은 지표를 사용한다. 용량이 바뀌어도 사용률은 표본별로 계산한다.
public enum ResourceHistory {
    INSTANCE("instance_metric_samples", null,
            "system_cpu_ratio process_cpu_ratio heap_used_bytes heap_max_bytes non_heap_used_bytes "
                    + "physical_memory_used_bytes physical_memory_total_bytes thread_live_count "
                    + "thread_peak_count gc_count gc_time_ms",
            new Ratio("heap_ratio", "heap_used_bytes", "heap_max_bytes"),
            new Ratio("memory_ratio", "physical_memory_used_bytes", "physical_memory_total_bytes")),
    DISK("disk_samples", "path_id", "used_bytes total_bytes available_bytes",
            new Ratio("disk_ratio", "used_bytes", "total_bytes")),
    POOL("db_pool_samples", "pool_id",
            "active idle max_size min_idle waiters max_wait_ms validation_latency_ms",
            new Ratio("pool_ratio", "active", "max_size"));

    private record Ratio(String name, String used, String total) {
        String expression() {
            return used + "::numeric / nullif(" + total + ",0)";
        }
    }

    public final String table;
    public final String subject;
    private final String[] fields;
    private final List<Ratio> ratios;

    ResourceHistory(String table, String subject, String fields, Ratio... ratios) {
        this.table = table;
        this.subject = subject;
        this.fields = fields.split(" ");
        this.ratios = List.of(ratios);
    }

    String metricValues() {
        return Stream.concat(
                Arrays.stream(fields).map(field -> "('" + field + "'," + field + "::numeric)"),
                ratios.stream().map(r -> "('" + r.name + "'," + r.expression() + ")"))
                .collect(Collectors.joining(","));
    }

    public String sampleValues() {
        return Stream.concat(Arrays.stream(fields),
                ratios.stream().map(r -> r.expression() + " as " + r.name))
                .collect(Collectors.joining(","));
    }

    // 원본을 지표별 행으로 늘리지 않고 구간마다 통계 한 건을 만든다.
    public String bucketStats() {
        return Stream.concat(Arrays.stream(fields), ratios.stream().map(Ratio::name))
                .map(field -> """
                        '%1$s', jsonb_build_object(
                            'count',count(%1$s), 'sum',sum(%1$s), 'avg',avg(%1$s),
                            'min',min(%1$s), 'max',max(%1$s),
                            'max_at',(array_agg(sampled_at order by %1$s desc,sampled_at)
                                filter (where %1$s is not null))[1])
                        """.formatted(field))
                .collect(Collectors.joining(","));
    }

    public String rawColumns() {
        return "project_id,instance_id,sampled_at,"
                + (subject == null ? "" : subject + ",status,") + String.join(",", fields);
    }

    public String averageColumns() {
        return "project_id,instance_id,sampled_at,"
                + (subject == null ? "" : "subject_id as " + subject + ",'UNKNOWN' as status,")
                + Arrays.stream(fields)
                        .map(field -> {
                            String avg = "(stats->'" + field + "'->>'avg')::numeric";
                            return (field.endsWith("_ratio") ? avg : "round(" + avg + ")") + " as " + field;
                        })
                        .collect(Collectors.joining(","));
    }
}
