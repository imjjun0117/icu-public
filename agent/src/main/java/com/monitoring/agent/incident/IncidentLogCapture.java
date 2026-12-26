package com.monitoring.agent.incident;

import com.monitoring.agent.transport.CollectorTransportHub;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
final class IncidentLogCapture {
    private static final org.slf4j.Logger log = LoggerFactory.getLogger(IncidentLogCapture.class);
    private final JdbcTemplate db;
    private final CollectorTransportHub hub;
    private final ObjectMapper json;
    private final AtomicBoolean running = new AtomicBoolean();

    IncidentLogCapture(JdbcTemplate db, CollectorTransportHub hub, ObjectMapper json) {
        this.db = db;
        this.hub = hub;
        this.json = json;
    }

    @Scheduled(fixedDelay = 3000)
    void schedule() {
        if (!running.compareAndSet(false, true)) return;
        Thread.startVirtualThread(() -> {
            try {
                // 한 번에 한 파일만 요청해 수집 서버와 고객사 디스크의 부하를 제한한다.
                for (int i = 0; i < 10; i++) {
                    if (!captureNext()) break;
                }
            } catch (RuntimeException ex) {
                log.warn("장애 로그 수집 작업 실패 ({})", ex.getClass().getSimpleName());
            } finally {
                running.set(false);
            }
        });
    }

    boolean captureNext() {
        // 네트워크 응답을 기다리는 동안 DB 잠금을 잡지 않는다. 재시작하면 예약 시간이 지난 뒤 재시도한다.
        var jobs = db.queryForList("""
                with next_job as (
                    select id from log_events
                    where retry_at <= now() and requested_at > now() - interval '1 day'
                    order by retry_at,id limit 1 for update skip locked
                )
                update log_events e set retry_at=now()+interval '30 seconds'
                from next_job n where e.id=n.id
                returning e.id,e.project_id,e.instance_id,e.log_id
                """);
        if (jobs.isEmpty()) return false;
        var job = jobs.getFirst();
        String project = (String) job.get("project_id");
        String instance = (String) job.get("instance_id");
        var sources = db.queryForList("""
                select l.name,l.path,l.encoding from log_sources l
                join instances i using(project_id,instance_id) join projects p using(project_id)
                where l.log_id=? and l.project_id=? and l.instance_id=?
                    and l.enabled and i.enabled and p.enabled and i.transport_mode='WSS'
                """, job.get("log_id"), project, instance);
        Object id = job.get("id");
        if (sources.isEmpty()) {
            db.update("delete from log_events where id=? and received_at is null", id);
            return true;
        }
        if (!hub.isConnected(project, instance)) return true;
        var source = sources.getFirst();
        JsonNode reply;
        try {
            reply = hub.readIncidentLog(project, instance,
                    (String) source.get("path"), (String) source.get("encoding"));
        } catch (Exception unavailable) {
            log.debug("장애 로그 재시도 예정: id={}, type={}", id, unavailable.getClass().getSimpleName());
            return true;
        }
        if ("LOG_READER_BUSY".equals(reply.path("code").asString(""))) return true;
        var identity = reply.path("identity");
        var text = reply.path("text");
        if (reply.has("code") || !project.equals(identity.path("project_id").asString(""))
                || !instance.equals(identity.path("instance_id").asString(""))
                || !text.isString() || text.asString().length() > 128 * 1024) {
            db.update("update log_events set retry_at=null where id=? and received_at is null", id);
            return true;
        }
        String payload = json.writeValueAsString(Map.of("text", text.asString().replace("\0", ""),
                "limited", reply.path("limited").asBoolean(false)));
        db.update("""
                update log_events set payload=?::jsonb,received_at=now(),retry_at=null,source_name=?
                where id=? and received_at is null
                """, payload, source.get("name"), id);
        return true;
    }
}
