package com.monitoring.agent.metric;

import java.util.Arrays;
import java.util.stream.Collectors;

// 집계와 이력 조회에서 같은 지표를 사용한다. 용량이 바뀌어도 사용률은 표본별로 계산한다.
public enum ResourceHistory {
    INSTANCE("instance_metric_samples", null,
            "system_cpu_ratio process_cpu_ratio heap_used_bytes heap_max_bytes non_heap_used_bytes "
                    + "physical_memory_used_bytes physical_memory_total_bytes thread_live_count "
                    + "thread_peak_count gc_count gc_time_ms",
            """
            ,('heap_ratio', heap_used_bytes::numeric / nullif(heap_max_bytes,0))
            ,('memory_ratio', physical_memory_used_bytes::numeric / nullif(physical_memory_total_bytes,0))
            """),
    DISK("disk_samples", "path_id", "used_bytes total_bytes",
            ",('disk_ratio', used_bytes::numeric / nullif(total_bytes,0))"),
    POOL("db_pool_samples", "pool_id",
            "active idle max_size min_idle waiters max_wait_ms validation_latency_ms",
            ",('pool_ratio', active::numeric / nullif(max_size,0))");

    public final String table;
    public final String subject;
    private final String[] fields;
    private final String ratios;

    ResourceHistory(String table, String subject, String fields, String ratios) {
        this.table = table;
        this.subject = subject;
        this.fields = fields.split(" ");
        this.ratios = ratios;
    }

    String metricValues() {
        return Arrays.stream(fields)
                .map(field -> "('" + field + "'," + field + "::numeric)")
                .collect(Collectors.joining(",")) + ratios;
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
