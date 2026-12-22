package com.monitoring.agent.transport;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;

class CollectorStartupConnectionsTest {
    @Test
    void retriesEveryThirtySecondsAndContinuesAfterFailure() throws Exception {
        Scheduled schedule =
                CollectorStartupConnections.class
                        .getMethod("reconnect")
                        .getAnnotation(Scheduled.class);
        assertEquals(30_000L, schedule.initialDelay());
        assertEquals(30_000L, schedule.fixedDelay());
        JdbcTemplate db = mock(JdbcTemplate.class);
        CollectorTransportHub hub = mock(CollectorTransportHub.class);
        when(db.queryForList(anyString()))
                .thenReturn(
                        List.of(
                                Map.of("project_id", "sample", "instance_id", "one"),
                                Map.of("project_id", "sample", "instance_id", "two")));
        when(hub.reconnect("sample", "one")).thenThrow(new IllegalStateException());
        when(hub.reconnect("sample", "two")).thenReturn(true);
        CollectorStartupConnections startup = new CollectorStartupConnections(db, hub);

        startup.connect(true);
        startup.connect(true);

        verify(hub, times(2)).reconnect("sample", "one");
        verify(hub, times(2)).reconnect("sample", "two");
        verify(hub, never()).startOnStartup(anyString(), anyString());
    }

    @Test
    void requestsOnlyEnabledWssTargetsAndContinuesAfterOneFailure() throws Exception {
        JdbcTemplate db = mock(JdbcTemplate.class);
        CollectorTransportHub hub = mock(CollectorTransportHub.class);
        when(db.queryForList(anyString()))
                .thenReturn(
                        List.of(
                                Map.of("project_id", "sample", "instance_id", "one"),
                                Map.of("project_id", "sample", "instance_id", "two")));
        when(hub.startOnStartup("sample", "one")).thenThrow(new IllegalStateException());
        when(hub.startOnStartup("sample", "two")).thenReturn(true);

        CollectorStartupConnections startup = new CollectorStartupConnections(db, hub);
        startup.connect();

        verify(db)
                .queryForList(
                        argThat(
                                sql ->
                                        sql.contains("i.enabled")
                                                && sql.contains("p.enabled")
                                                && sql.contains("i.transport_mode = 'WSS'")));
        verify(hub).startOnStartup("sample", "one");
        verify(hub).startOnStartup("sample", "two");
    }

    @Test
    void startsOnlyOnceWithoutBlockingApplicationReady() throws Exception {
        JdbcTemplate db = mock(JdbcTemplate.class);
        CollectorTransportHub hub = mock(CollectorTransportHub.class);
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        CountDownLatch finished = new CountDownLatch(1);
        when(db.queryForList(anyString()))
                .thenAnswer(
                        call -> {
                            entered.countDown();
                            assertTrue(release.await(5, TimeUnit.SECONDS));
                            finished.countDown();
                            return List.of();
                        });
        CollectorStartupConnections startup = new CollectorStartupConnections(db, hub);
        try {
            startup.start();
            assertTrue(entered.await(2, TimeUnit.SECONDS));
            startup.start();
            startup.reconnect();
            verify(db, times(1)).queryForList(anyString());
        } finally {
            release.countDown();
            assertTrue(finished.await(2, TimeUnit.SECONDS));
            startup.stop();
        }
    }

    @Test
    void shutdownPreventsNewStartupWork() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        CollectorTransportHub hub = mock(CollectorTransportHub.class);
        CollectorStartupConnections startup = new CollectorStartupConnections(db, hub);
        startup.stop();
        startup.start();
        startup.reconnect();
        verifyNoInteractions(db, hub);
    }
}
