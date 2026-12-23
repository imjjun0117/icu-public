package com.monitoring.collector.metrics.db;

import static org.junit.Assert.*;

import com.google.gson.Gson;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;
import org.junit.Test;

public class JdbcPoolTest {
    public interface Dbcp extends DataSource {
        int getNumActive();
        int getNumIdle();
        int getMaxActive();
    }

    public interface Dbcp2 extends DataSource {
        int getNumActive();
        int getNumIdle();
        int getMaxTotal();
        int getNumWaiters();
    }

    public interface Hikari extends DataSource {
        Object getHikariPoolMXBean();
        int getActiveConnections();
        int getIdleConnections();
        int getMaximumPoolSize();
        int getThreadsAwaitingConnection();
    }

    public interface Tomcat extends DataSource {
        int getActive();
        int getIdle();
        int getMaxActive();
        int getWaitCount();
    }

    private static final Gson JSON = new Gson();

    @Test
    public void poolStatisticsDoNotBorrowAConnection() {
        for (Class<?> type : new Class<?>[] {Dbcp.class, Dbcp2.class, Hikari.class, Tomcat.class}) {
            AtomicInteger calls = new AtomicInteger();
            JdbcPool pool = new JdbcPool("main", "main", source(type, calls));
            assertEquals(Integer.valueOf(2), pool.collect().getActive());
            assertEquals(Integer.valueOf(10), pool.collect().getMax());
            String stats = JSON.toJson(pool.collect());
            assertEquals(type != Dbcp.class, stats.contains("\"waiters\":2"));
            assertEquals(0, calls.get());
        }
        assertNull(new JdbcPool("main", "missing", null).collect().getActive());
    }

    @Test
    public void connectionCheckIsIndependentOfPoolStatistics() throws Exception {
        for (Class<?> type : new Class<?>[] {DataSource.class, Dbcp.class, Dbcp2.class, Hikari.class, Tomcat.class}) {
            AtomicInteger calls = new AtomicInteger();
            JdbcPool pool = new JdbcPool("main", "main", source(type, calls));
            try {
                pool.configure(60, 3);
                String data = "";
                for (int i = 0; i < 100 && !data.contains("\"UP\""); i++) {
                    data = JSON.toJson(pool.collect());
                    Thread.sleep(5);
                }
                assertTrue(data, data.contains("\"UP\""));
                assertTrue(data.contains("\"validation_latency_ms\""));
                assertEquals(1, calls.get());
                if (type == DataSource.class) assertNull(pool.collect().getActive());
                pool.configure(0, 3);
                assertTrue(JSON.toJson(pool.collect()).contains("DISABLED"));
            } finally {
                pool.close();
            }
        }
    }

    private static DataSource source(Class<?> type, final AtomicInteger calls) {
        InvocationHandler fake = new InvocationHandler() {
            @Override
            public Object invoke(Object proxy, Method method, Object[] args) {
                String name = method.getName();
                if ("getHikariPoolMXBean".equals(name)) return proxy;
                if ("getConnection".equals(name)) {
                    calls.incrementAndGet();
                    return Proxy.newProxyInstance(
                            getClass().getClassLoader(), new Class<?>[] {Connection.class}, this);
                }
                if ("isValid".equals(name)) return Boolean.TRUE;
                if ("close".equals(name)) return null;
                return Integer.valueOf(name.contains("Max") ? 10 : 2);
            }
        };
        return (DataSource) Proxy.newProxyInstance(
                JdbcPoolTest.class.getClassLoader(), new Class<?>[] {type}, fake);
    }
}
