package com.monitoring.collector.metrics;

import static org.junit.Assert.*;

import java.io.File;
import java.util.HashMap;
import java.util.Map;
import org.junit.Test;

public class SystemMetricsTest {
    @Test
    public void reservedBlocksAndQuotasAreNotUsedBytes() {
        Map<String, Object> disk = DiskMetrics.sample("web", "web", 1000, 750, 700);
        assertEquals(250L, disk.get("used_bytes"));
        assertEquals(700L, disk.get("available_bytes"));
        assertEquals(250L, DiskMetrics.sample("web", "web", 1000, 750, 750).get("used_bytes"));
        assertEquals(0L, DiskMetrics.sample("web", "web", 1000, 750, 0).get("available_bytes"));
        assertNull(DiskMetrics.sample("web", "web", 0, 0, 0).get("used_bytes"));
        assertNull(DiskMetrics.sample("web", "web", 1000, 1001, 500).get("used_bytes"));
    }

    @Test
    public void readsLocalVolumeAndJvm() throws Exception {
        Map<String, Object> disk = DiskMetrics.collect("tmp", "tmp", new File(System.getProperty("java.io.tmpdir")));
        assertTrue((Long) disk.get("total_bytes") > 0);
        assertTrue((Long) disk.get("available_bytes") + (Long) disk.get("used_bytes") <= (Long) disk.get("total_bytes"));
        assertTrue((Long) JvmMetrics.collect().get("heap_used_bytes") > 0);
        assertTrue((Long) SystemMetrics.collect().get("physical_memory_total_bytes") > 0);
    }

    @Test
    public void invalidCountersAreNotRecordedAsZeroOrFullUsage() {
        Map<String, Object> values = new HashMap<String, Object>();
        MemoryMetrics.useJvm(values, 1000L, 750L);
        assertEquals(250L, values.get("physical_memory_used_bytes"));
        MemoryMetrics.useJvm(values, 1000L, 1001L);
        assertNull(values.get("physical_memory_used_bytes"));
        assertNull(SystemMetrics.cpu(Double.NaN));
        assertNull(SystemMetrics.cpu(-1));
        assertNull(SystemMetrics.cpu(1.1));
        assertEquals(Double.valueOf(0), SystemMetrics.cpu(0));
    }
}
