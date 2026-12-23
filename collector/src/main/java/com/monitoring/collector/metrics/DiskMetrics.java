package com.monitoring.collector.metrics;

import java.io.File;
import java.io.IOException;
import java.nio.file.FileStore;
import java.nio.file.Files;
import java.util.LinkedHashMap;
import java.util.Map;

public final class DiskMetrics {
    private DiskMetrics() {}

    public static Map<String, Object> collect(String id, String display, File path) throws IOException {
        FileStore volume = Files.getFileStore(path.toPath());
        return sample(id, display, volume.getTotalSpace(), volume.getUnallocatedSpace(), volume.getUsableSpace());
    }

    // 파일시스템 예약 공간과 계정별 할당량은 앱 가용량에만 영향을 준다.
    static Map<String, Object> sample(String id, String display, long total, long free, long usable) {
        Map<String, Object> disk = new LinkedHashMap<String, Object>();
        disk.put("path_id", id);
        disk.put("path_display", display);
        boolean valid = total > 0 && free >= 0 && free <= total;
        disk.put("total_bytes", total > 0 ? Long.valueOf(total) : null);
        disk.put("used_bytes", valid ? Long.valueOf(total - free) : null);
        disk.put("available_bytes", valid && usable >= 0 ? Long.valueOf(Math.min(usable, free)) : null);
        return disk;
    }
}
