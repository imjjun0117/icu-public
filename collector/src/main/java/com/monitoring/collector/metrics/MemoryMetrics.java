package com.monitoring.collector.metrics;

import java.io.BufferedReader;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Map;

// 사용량과 전체 용량은 항상 같은 범위에서 읽는다.
final class MemoryMetrics {
    private MemoryMetrics() {}

    static void collect(Map<String, Object> values, Long total, Long free) {
        try {
            if ("Linux".equalsIgnoreCase(System.getProperty("os.name"))) {
                collect(values, total, free, Paths.get("/proc"), Paths.get("/sys/fs/cgroup"));
                return;
            }
        } catch (SecurityException ignored) {
            // WAS에서 운영체제 속성 조회를 제한할 수 있다.
        }
        useJvm(values, total, free);
    }

    static void collect(
            Map<String, Object> values,
            Long total,
            Long free,
            Path proc,
            Path cgroups) {
        try {
            if (readLinux(values, total, proc, cgroups)) {
                return;
            }
        } catch (IOException | SecurityException | IllegalArgumentException ignored) {
            // procfs 접근 제한이나 구형 커널에서는 기존 JVM 지표를 유지한다.
        }
        useJvm(values, total, free);
    }

    static void useJvm(Map<String, Object> values, Long total, Long free) {
        values.put("memory_basis", "MXBEAN");
        boolean valid = total != null && total > 0;
        values.put("physical_memory_total_bytes", valid ? total : null);
        values.put("physical_memory_used_bytes",
                valid && free != null && free >= 0 && free <= total ? Long.valueOf(total - free) : null);
    }

    private static boolean readLinux(
            Map<String, Object> values, Long jvmTotal, Path proc, Path cgroups) throws IOException {
        long total = -1, available = -1, swap = -1, swapFree = -1;
        try (BufferedReader reader = Files.newBufferedReader(
                proc.resolve("meminfo"), StandardCharsets.US_ASCII)) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.startsWith("MemTotal:")) {
                    total = bytes(line);
                } else if (line.startsWith("MemAvailable:")) {
                    available = bytes(line);
                } else if (line.startsWith("SwapTotal:")) {
                    swap = bytes(line);
                } else if (line.startsWith("SwapFree:")) {
                    swapFree = bytes(line);
                }
            }
        }
        if (total <= 0) {
            return false;
        }
        if (readLimit(values, proc.resolve("self/cgroup"), cgroups, total)) {
            return true;
        }
        if (available < 0 || available > total || (jvmTotal != null && jvmTotal < total)) {
            return false;
        }
        values.put("memory_basis", "MEM_AVAILABLE");
        values.put("physical_memory_total_bytes", total);
        values.put("physical_memory_used_bytes", total - available);
        if (swapFree >= 0 && swap >= swapFree) {
            values.put("swap_total_bytes", swap);
            values.put("swap_used_bytes", swap - swapFree);
        }
        return true;
    }

    private static long bytes(String line) {
        String[] parts = line.split("\\s+");
        if (parts.length != 3 || !"kB".equals(parts[2])) {
            return -1;
        }
        try {
            long kb = Long.parseLong(parts[1]);
            return kb >= 0 && kb <= Long.MAX_VALUE / 1024 ? kb * 1024 : -1;
        } catch (NumberFormatException ignored) {
            return -1;
        }
    }

    // 혼합 계층에서는 memory 컨트롤러가 등록된 v1을 우선한다.
    private static boolean readLimit(
            Map<String, Object> values, Path membership, Path root, long host) throws IOException {
        String group = null;
        boolean v1 = false;
        for (String line : Files.readAllLines(membership, StandardCharsets.UTF_8)) {
            String[] fields = line.split(":", 3);
            if (fields.length != 3) {
                continue;
            }
            if (("," + fields[1] + ",").contains(",memory,")) {
                v1 = true;
                root = root.resolve("memory");
                group = fields[2];
                break;
            }
            if ("0".equals(fields[0]) && fields[1].isEmpty()) {
                group = fields[2];
            }
        }
        if (group == null) {
            return false;
        }
        if (!group.startsWith("/")) {
            throw new IOException("Invalid cgroup path");
        }
        Path dir = root.resolve(group.substring(1)).normalize();
        String limitName = v1 ? "memory.limit_in_bytes" : "memory.max";
        if (!dir.startsWith(root)) {
            throw new IOException("Invalid memory cgroup");
        }
        // 컨테이너의 그룹 자체가 마운트 루트인 경우 경로가 중복될 수 있다.
        if (Files.notExists(dir) && Files.isRegularFile(root.resolve(limitName))) {
            dir = root;
        }
        if (!Files.isDirectory(dir)) {
            throw new IOException("Missing memory cgroup");
        }
        // 상위 그룹의 제한이 더 작으면 해당 그룹의 사용량과 짝을 맞춘다.
        Path limited = null;
        long limit = host;
        while (dir != null && dir.startsWith(root)) {
            Path file = dir.resolve(limitName);
            if (!Files.notExists(file)) {
                long candidate = readCounter(file);
                if (candidate == 0) {
                    throw new IOException("Zero memory limit");
                }
                if (candidate > 0 && candidate <= limit && (limited == null || candidate < limit)) {
                    limit = candidate;
                    limited = dir;
                }
            }
            dir = dir.getParent();
        }
        if (limited == null) {
            return false;
        }
        long used = readCounter(limited.resolve(v1 ? "memory.usage_in_bytes" : "memory.current"));
        if (used < 0) {
            throw new IOException("Invalid memory usage");
        }
        values.put("memory_basis", v1 ? "CGROUP_V1" : "CGROUP_V2");
        values.put("physical_memory_total_bytes", limit);
        values.put("physical_memory_used_bytes", used);
        if (!v1) {
            try {
                long swap = readCounter(limited.resolve("memory.swap.max"));
                long current = readCounter(limited.resolve("memory.swap.current"));
                if (swap >= 0 && current >= 0) {
                    values.put("swap_total_bytes", swap);
                    values.put("swap_used_bytes", current);
                }
            } catch (IOException | SecurityException | NumberFormatException ignored) {
                // 스왑 계측이 없어도 RAM 표본은 유지한다.
            }
        }
        return true;
    }

    private static long readCounter(Path file) throws IOException {
        try (BufferedReader reader = Files.newBufferedReader(file, StandardCharsets.US_ASCII)) {
            String value = reader.readLine();
            if ("max".equals(value)) {
                return -1;
            }
            long counter = Long.parseLong(value);
            if (counter < 0) {
                throw new IOException("Invalid memory counter");
            }
            return counter;
        }
    }
}
