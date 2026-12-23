package com.monitoring.collector.metrics;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import static org.junit.Assert.*;

public class MemoryMetricsTest {
    @Rule public final TemporaryFolder files = new TemporaryFolder();

    private Path proc;
    private Path groups;

    @Before
    public void setup() throws IOException {
        proc = files.newFolder("proc").toPath();
        groups = files.newFolder("cgroup").toPath();
        write(proc, "self/cgroup", "0::/\n");
        write(proc, "meminfo", "MemTotal: 32763904 kB\nMemFree: 277504 kB\n"
                + "MemAvailable: 12135424 kB\nSwapTotal: 4294656 kB\nSwapFree: 5120 kB\n");
    }

    @Test
    public void availableMemoryExcludesReclaimableCacheAndSwap() {
        Map<String, Object> values = collect();
        assertEquals("MEM_AVAILABLE", values.get("memory_basis"));
        assertEquals(31996L << 20, values.get("physical_memory_total_bytes"));
        assertEquals(20145L << 20, values.get("physical_memory_used_bytes"));
        assertEquals(4194L << 20, values.get("swap_total_bytes"));
        assertEquals(4189L << 20, values.get("swap_used_bytes"));
    }

    @Test
    public void unavailableOrInvalidProcDataKeepsJvmPair() throws IOException {
        for (String available : new String[] {"", "bad", "-1", "201", "9223372036854775807"}) {
            write(proc, "meminfo", "MemTotal: 200 kB\nMemAvailable: " + available + " kB\n");
            assertJvmFallback(collect());
        }
        Files.delete(proc.resolve("meminfo"));
        assertJvmFallback(collect());
    }

    @Test
    public void zeroAvailableIsValidAndNoSwapIsDistinctFromUnknown() throws IOException {
        write(proc, "meminfo", "MemTotal: 200 kB\nMemAvailable: 0 kB\nSwapTotal: 0 kB\nSwapFree: 0 kB\n");
        Map<String, Object> values = collect();
        assertEquals(204800L, values.get("physical_memory_used_bytes"));
        assertEquals(0L, values.get("swap_total_bytes"));
    }

    @Test
    public void cgroupV2UsesMatchingParentLimitAndCounters() throws IOException {
        write(proc, "self/cgroup", "0::/service/app\n");
        write(groups, "service/app/memory.max", "max");
        write(groups, "service/memory.max", "4000");
        write(groups, "service/memory.current", "500");
        write(groups, "service/memory.swap.max", "100");
        write(groups, "service/memory.swap.current", "70");
        Map<String, Object> values = collect();
        assertEquals("CGROUP_V2", values.get("memory_basis"));
        assertEquals(4000L, values.get("physical_memory_total_bytes"));
        assertEquals(500L, values.get("physical_memory_used_bytes"));
        assertEquals(70L, values.get("swap_used_bytes"));
        write(groups, "service/memory.swap.max", "max");
        assertFalse(collect().containsKey("swap_total_bytes"));
        Files.delete(groups.resolve("service/memory.current"));
        assertJvmFallback(collect());
    }

    @Test
    public void v1UsesMemoryControllerWithoutHostSwap() throws IOException {
        write(proc, "self/cgroup", "5:memory:/demo\n0::/\n");
        write(groups, "memory/demo/memory.limit_in_bytes", "2000");
        write(groups, "memory/demo/memory.usage_in_bytes", "300");
        Map<String, Object> values = collect();
        assertEquals("CGROUP_V1", values.get("memory_basis"));
        assertEquals(2000L, values.get("physical_memory_total_bytes"));
        assertEquals(300L, values.get("physical_memory_used_bytes"));
        assertFalse(values.containsKey("swap_total_bytes"));
    }

    @Test
    public void mountedGroupRootUsesLocalCountersOrFallsBackOnInvalidLimit() throws IOException {
        write(proc, "self/cgroup", "5:memory:/docker/abc\n");
        write(groups, "memory/memory.limit_in_bytes", "2048");
        write(groups, "memory/memory.usage_in_bytes", "400");
        Map<String, Object> values = collect();
        assertEquals("CGROUP_V1", values.get("memory_basis"));
        assertEquals(2048L, values.get("physical_memory_total_bytes"));
        assertEquals(400L, values.get("physical_memory_used_bytes"));
        write(groups, "memory/memory.limit_in_bytes", "0");
        assertJvmFallback(collect());
        write(groups, "memory/memory.limit_in_bytes", "-10");
        assertJvmFallback(collect());
    }

    @Test
    public void smallerJvmLimitNeverUsesHostAvailable() {
        Map<String, Object> values = new HashMap<String, Object>();
        MemoryMetrics.collect(values, 1000L, 400L, proc, groups);
        assertEquals("MXBEAN", values.get("memory_basis"));
        assertEquals(600L, values.get("physical_memory_used_bytes"));
    }

    private Map<String, Object> collect() {
        Map<String, Object> values = new HashMap<String, Object>();
        MemoryMetrics.collect(values, 31996L << 20, 271L << 20, proc, groups);
        return values;
    }

    private void assertJvmFallback(Map<String, Object> values) {
        assertEquals("MXBEAN", values.get("memory_basis"));
        assertEquals(31996L << 20, values.get("physical_memory_total_bytes"));
        assertEquals(31725L << 20, values.get("physical_memory_used_bytes"));
        assertFalse(values.containsKey("swap_used_bytes"));
    }

    private void write(Path root, String name, String value) throws IOException {
        Path path = root.resolve(name);
        Files.createDirectories(path.getParent());
        Files.write(path, value.getBytes(StandardCharsets.UTF_8));
    }
}
