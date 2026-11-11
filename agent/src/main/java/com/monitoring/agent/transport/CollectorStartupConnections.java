package com.monitoring.agent.transport;

import jakarta.annotation.PreDestroy;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

// Agent 기동 후 활성 WSS 대상에 한 번 연결 요청. HTTP 방식과 운영 중 수동 종료는 유지
@Component
public final class CollectorStartupConnections {
    private static final Logger log = LoggerFactory.getLogger(CollectorStartupConnections.class);
    private final JdbcTemplate db;
    private final CollectorTransportHub hub;
    private Thread worker;
    private volatile boolean closing;

    public CollectorStartupConnections(JdbcTemplate db, CollectorTransportHub hub) {
        this.db = db;
        this.hub = hub;
    }

    // 준비 완료와 연결 요청을 분리해 느린 Collector가 Agent 기동을 막지 않도록 처리
    @EventListener(ApplicationReadyEvent.class)
    public synchronized void start() {
        if (closing || worker != null) {
            return;
        }
        worker = Thread.ofVirtual().name("collector-startup-connections").start(this::connect);
    }

    void connect() {
        List<Map<String, Object>> targets;
        try {
            targets =
                    db.queryForList(
                            """
                            select
                                i.project_id
                                ,i.instance_id
                            from instances i
                            join projects p using(project_id)
                            where
                                i.enabled
                                and p.enabled
                                and i.transport_mode = 'WSS'
                            order by i.project_id, i.instance_id
                            """);
        } catch (RuntimeException failed) {
            log.warn("기동 연결 대상 조회 실패: {}", failed.getClass().getSimpleName());
            return;
        }

        int requested = 0;
        int skipped = 0;
        int failed = 0;
        for (Map<String, Object> target : targets) {
            if (closing || Thread.currentThread().isInterrupted()) {
                return;
            }
            String project = target.get("project_id").toString();
            String instance = target.get("instance_id").toString();
            try {
                if (hub.startOnStartup(project, instance)) {
                    requested++;
                } else {
                    skipped++;
                }
            } catch (Exception error) {
                failed++;
                log.warn(
                        "기동 WSS 연결 요청 실패: {}/{} ({})",
                        project,
                        instance,
                        error.getClass().getSimpleName());
            }
        }
        log.info(
                "기동 WSS 연결 요청 완료: 요청 {}건, 수동 조작으로 제외 {}건, 실패 {}건",
                requested,
                skipped,
                failed);
    }

    @PreDestroy
    public synchronized void stop() {
        closing = true;
        if (worker != null) {
            worker.interrupt();
        }
    }
}
