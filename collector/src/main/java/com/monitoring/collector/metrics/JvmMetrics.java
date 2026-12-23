package com.monitoring.collector.metrics;

import com.monitoring.collector.UtcClock;
import java.lang.management.GarbageCollectorMXBean;
import java.lang.management.ManagementFactory;
import java.lang.management.MemoryUsage;
import java.lang.management.RuntimeMXBean;
import java.util.LinkedHashMap;
import java.util.Map;

public final class JvmMetrics {
    private JvmMetrics() {}

    // JVM 메모리·스레드·GC 지표 조회
    public static Map<String, Object> collect() {
        RuntimeMXBean runtime = ManagementFactory.getRuntimeMXBean();
        MemoryUsage heap = ManagementFactory.getMemoryMXBean().getHeapMemoryUsage();
        MemoryUsage nonHeap = ManagementFactory.getMemoryMXBean().getNonHeapMemoryUsage();
        Long gcCount = null;
        Long gcTime = null;
        for (GarbageCollectorMXBean gc : ManagementFactory.getGarbageCollectorMXBeans()) {
            gcCount = accumulate(gcCount, gc.getCollectionCount());
            gcTime = accumulate(gcTime, gc.getCollectionTime());
        }
        Map<String, Object> value = new LinkedHashMap<String, Object>();
        value.put("pid", pid(runtime.getName()));
        value.put("start_time", UtcClock.format(runtime.getStartTime()));
        value.put("uptime_ms", Long.valueOf(runtime.getUptime()));
        value.put("java_vendor", System.getProperty("java.vendor"));
        value.put("java_version", System.getProperty("java.version"));
        value.put("process_cpu_ratio", SystemMetrics.processCpu());
        value.put("heap_used_bytes", Long.valueOf(heap.getUsed()));
        value.put("heap_max_bytes", heap.getMax() < 0 ? null : Long.valueOf(heap.getMax()));
        value.put("non_heap_used_bytes", Long.valueOf(nonHeap.getUsed()));
        value.put(
                "thread_live_count",
                Integer.valueOf(ManagementFactory.getThreadMXBean().getThreadCount()));
        value.put(
                "thread_peak_count",
                Integer.valueOf(ManagementFactory.getThreadMXBean().getPeakThreadCount()));
        value.put("gc_count", gcCount);
        value.put("gc_time_ms", gcTime);
        return value;
    }

    private static Long accumulate(Long total, long value) {
        if (value < 0) return total;
        return total == null ? value : total + value;
    }

    private static Long pid(String runtimeName) {
        int separator = runtimeName.indexOf('@');
        if (separator <= 0) {
            return null;
        }
        try {
            return Long.valueOf(runtimeName.substring(0, separator));
        } catch (NumberFormatException ignored) {
            return null;
        }
    }
}
