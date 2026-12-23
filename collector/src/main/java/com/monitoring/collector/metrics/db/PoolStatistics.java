package com.monitoring.collector.metrics.db;

import com.monitoring.collector.DbPoolMetrics;
import javax.sql.DataSource;

// HikariCP, Tomcat JDBC, DBCP가 공개한 현재 통계만 읽는다.
final class PoolStatistics {
    private PoolStatistics() {}

    static DbPoolMetrics snapshot(String id, String name, DataSource source,
            Long latency, String state, String checkedAt) {
        Object stats = read(source, "getHikariPoolMXBean");
        if (stats == null) stats = source;
        Integer active = count(stats, "getNumActive", "getActive", "getActiveConnections");
        Integer idle = count(stats, "getNumIdle", "getIdle", "getIdleConnections");
        Integer max = count(source, "getMaxTotal", "getMaxActive", "getMaximumPoolSize");
        Integer min = count(source, "getMinIdle", "getMinimumIdle");
        Integer waiting = count(stats, "getThreadsAwaitingConnection", "getNumWaiters", "getWaitCount");
        Object wait = read(source, "getMaxWaitMillis");
        if (wait == null) wait = read(source, "getMaxWait");
        if (wait == null) wait = read(source, "getConnectionTimeout");
        Long limit = wait instanceof Number && ((Number) wait).longValue() >= 0
                ? Long.valueOf(((Number) wait).longValue()) : null;
        return new DbPoolMetrics(id, name, active, idle, max, min, waiting, limit, latency,
                state, checkedAt);
    }

    private static Object read(Object bean, String method) {
        if (bean == null) return null;
        try {
            return bean.getClass().getMethod(method).invoke(bean);
        } catch (Exception unavailable) {
            return null;
        } catch (LinkageError unsupported) {
            return null;
        }
    }

    private static Integer count(Object bean, String... methods) {
        for (String key : methods) {
            Object value = read(bean, key);
            if (value instanceof Number) {
                int n = ((Number) value).intValue();
                return n < 0 ? null : Integer.valueOf(n);
            }
        }
        return null;
    }
}
