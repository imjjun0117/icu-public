package com.monitoring.collector.metrics;

import java.lang.management.ManagementFactory;
import java.util.LinkedHashMap;
import java.util.Map;

// 최신 JDK의 컨테이너 인식 API를 우선하고 Java 7/8에서는 기존 MXBean을 사용한다.
public final class SystemMetrics {
    private SystemMetrics() {}

    public static Map<String, Object> collect() {
        Map<String, Object> values = new LinkedHashMap<String, Object>();
        values.put("system_cpu_ratio", cpu(read("getCpuLoad", "getSystemCpuLoad")));
        MemoryMetrics.collect(values,
                bytes("getTotalMemorySize", "getTotalPhysicalMemorySize"),
                bytes("getFreeMemorySize", "getFreePhysicalMemorySize"));
        return values;
    }

    static Double processCpu() {
        return cpu(read("getProcessCpuLoad"));
    }

    static Double cpu(Number value) {
        if (value == null) return null;
        double load = value.doubleValue();
        return load >= 0 && load <= 1 ? Double.valueOf(load) : null;
    }

    private static Long bytes(String... methods) {
        Number value = read(methods);
        return value == null || value.longValue() < 0 ? null : Long.valueOf(value.longValue());
    }

    private static Number read(String... methods) {
        try {
            Object bean = ManagementFactory.getOperatingSystemMXBean();
            Class<?> type = Class.forName("com.sun.management.OperatingSystemMXBean");
            if (!type.isInstance(bean)) return null;
            for (String method : methods) {
                try {
                    return (Number) type.getMethod(method).invoke(bean);
                } catch (NoSuchMethodException olderJdk) {
                    // 해당 JDK에서 지원하는 이름으로 다시 조회한다.
                }
            }
        } catch (Exception unavailable) {
            // 지원하지 않는 지표는 0과 구분한다.
        }
        return null;
    }
}
