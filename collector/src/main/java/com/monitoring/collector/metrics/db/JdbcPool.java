package com.monitoring.collector.metrics.db;

import com.monitoring.collector.DbPoolMetrics;
import com.monitoring.collector.DbPoolMetricsProvider;
import com.monitoring.collector.UtcClock;
import java.sql.Connection;
import java.sql.SQLFeatureNotSupportedException;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;

// 풀 통계는 메모리에서만 읽는다. 연결 확인이 지연돼도 자원 수집과 XLog 전송을 막지 않는다.
public final class JdbcPool implements DbPoolMetricsProvider {
    private final String id;
    private final String name;
    private final DataSource source;
    private int interval;
    private int timeout;
    private long next;
    private long started;
    private Thread worker;
    private String state = "DISABLED";
    private String checkedAt;
    private Long latency;
    private boolean closed;

    public JdbcPool(String id, String name, DataSource source) {
        this.id = id;
        this.name = name;
        this.source = source;
    }

    @Override
    public synchronized DbPoolMetrics collect() {
        if (source == null) {
            return PoolStatistics.snapshot(id, name, null, null, "UNSUPPORTED", null);
        }
        long now = System.nanoTime();
        boolean enabled = interval > 0 && !closed;
        if (enabled && next != 0 && worker != null && !"TIMEOUT".equals(state)
                && now - started >= TimeUnit.SECONDS.toNanos(timeout)) {
            state = "TIMEOUT";
            latency = null;
            checkedAt = UtcClock.now();
            worker.interrupt();
        }
        DbPoolMetrics sample = PoolStatistics.snapshot(id, name, source, latency, state, checkedAt);
        if (enabled && worker == null && (next == 0 || now - next >= 0)) {
            started = now;
            next = now + TimeUnit.SECONDS.toNanos(interval);
            final int seconds = timeout;
            worker = new Thread(new Runnable() {
                @Override
                public void run() {
                    validate(seconds);
                }
            }, "icu-db-" + id);
            worker.setDaemon(true);
            worker.start();
        }
        return sample;
    }

    public synchronized void configure(int seconds, int limit) {
        if (seconds == interval && timeout == limit) return;
        interval = seconds;
        timeout = limit;
        next = 0;
        state = seconds == 0 ? "DISABLED" : "PENDING";
        checkedAt = null;
        latency = null;
        if (worker != null) worker.interrupt();
    }

    private void validate(int seconds) {
        String result = "DOWN";
        try (Connection connection = source.getConnection()) {
            long left = TimeUnit.SECONDS.toNanos(seconds) - (System.nanoTime() - started);
            long oneSecond = TimeUnit.SECONDS.toNanos(1);
            if (left > 0 && connection.isValid((int) ((left + oneSecond - 1) / oneSecond))) {
                result = "UP";
            }
        } catch (SQLFeatureNotSupportedException | AbstractMethodError unsupported) {
            result = "UNSUPPORTED";
        } catch (Exception failed) {
            // 접속 정보와 드라이버 오류 원문은 수집하지 않는다.
        } finally {
            synchronized (this) {
                long elapsed = System.nanoTime() - started;
                if (!closed && interval > 0 && next != 0) {
                    state = elapsed >= TimeUnit.SECONDS.toNanos(seconds) ? "TIMEOUT" : result;
                    latency = Long.valueOf(TimeUnit.NANOSECONDS.toMillis(elapsed));
                    checkedAt = UtcClock.now();
                }
                worker = null;
            }
        }
    }

    public synchronized void close() {
        closed = true;
        if (worker != null) worker.interrupt();
    }
}
