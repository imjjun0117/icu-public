package com.monitoring.agent.incident;

import com.monitoring.agent.dashboard.DashboardStatusCauseQuery;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

// 최신 상태를 주기적으로 판정하여 동일 항목의 장애 발생·복구 이력 유지
@Component
public class IncidentMonitor {
    private final JdbcTemplate db;
    private final DashboardStatusCauseQuery observations;
    private final ObjectMapper json;

    public IncidentMonitor(
            JdbcTemplate db, DashboardStatusCauseQuery observations, ObjectMapper json) {
        this.db = db;
        this.observations = observations;
        this.json = json;
    }

    @Scheduled(fixedDelay = 15_000L, initialDelay = 15_000L)
    @Transactional(timeout = 30)
    public void reconcile() {
        // 여러 Agent가 동시에 판정해도 발생·복구 이벤트를 한 번만 기록
        if (!Boolean.TRUE.equals(
                db.queryForObject(
                        "select pg_try_advisory_xact_lock(hashtext('monitor.incidents'))",
                        Boolean.class))) {
            return;
        }
        var active = loadOpenIncidents();
        var rules = new ResourceIncidentRules(db);
        var targets = new TargetIncidentRules(db);
        Set<String> present = new HashSet<>();
        for (var observation : observations.observations()) {
            String kind = text(observation, "kind");
            if (!List.of("COLLECTION", "METRIC", "CHECK", "CERTIFICATE").contains(kind)) {
                continue;
            }
            String source = sourceKey(kind, observation);
            String key = observation.get("project_id") + "/" + source;
            var existing = active.get(key);
            boolean open = existing != null;
            if (!rules.apply(observation, open) || !targets.apply(observation, open)) {
                continue;
            }
            present.add(key);
            recordObservation(source, observation, existing);
        }

        for (var entry : active.entrySet()) {
            if (!present.contains(entry.getKey())) {
                close(
                        ((Number) entry.getValue().get("incident_id")).longValue(),
                        "MONITORING_STOPPED");
            }
        }
    }

    private Map<String, Map<String, Object>> loadOpenIncidents() {
        Map<String, Map<String, Object>> active = new HashMap<>();
        for (var row :
                db.queryForList(
                        """
                select
                    incident_id
                    ,project_id
                    ,source_key
                    ,latest_observation::text
                from incidents
                where
                    closed_at is null
                for update
                """)) {
            active.put(row.get("project_id") + "/" + row.get("source_key"), row);
        }
        return active;
    }

    // 인증서는 인스턴스가 달라도 프로젝트 안에서 같은 대상으로 추적한다.
    private String sourceKey(String kind, Map<String, Object> observation) {
        return json.writeValueAsString(
                List.of(
                        kind,
                        "CERTIFICATE".equals(kind)
                                ? ""
                                : text(observation, "instance_id"),
                        "METRIC".equals(kind) ? text(observation, "metric_key") : "",
                        text(observation, "subject_id")));
    }

    private void recordObservation(
            String source, Map<String, Object> observation, Map<String, Object> existing) {
        String status = text(observation, "status");
        boolean detected = "WARN".equals(status) || "DOWN".equals(status);
        if (existing == null) {
            if (detected) {
                open(source, observation, json.writeValueAsString(observation));
            }
            return;
        }

        long id = ((Number) existing.get("incident_id")).longValue();
        String payload = json.writeValueAsString(observation);
        if (!detected) {
            // 미확인은 정상화가 아니므로 최신 판정만 갱신한다.
            db.update(
                    "update incidents set latest_observation = ?::jsonb where incident_id = ?",
                    payload,
                    id);
            if ("UP".equals(status)) {
                close(id, "RECOVERED");
            }
            return;
        }

        String previous = json.readTree(existing.get("latest_observation").toString())
                .path("status").asString();
        db.update(
                """
                update incidents
                set last_detected_at = now()
                    ,severity = case when severity = 'DOWN' then severity else ? end
                    ,latest_observation = ?::jsonb
                where
                    incident_id = ?
                """,
                status,
                payload,
                id);
        if (!previous.equals(status)) {
            event(id, "STATUS_CHANGED", "상태: " + status);
        }
    }

    private void open(String source, Map<String, Object> observation, String payload) {
        Long id =
                db.queryForObject(
                        """
                insert into incidents(
                    project_id
                    ,instance_id
                    ,source_key
                    ,kind
                    ,metric_key
                    ,subject_id
                    ,subject_name
                    ,severity
                    ,first_observation
                    ,latest_observation)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb)
                returning incident_id
                """,
                        Long.class,
                        observation.get("project_id"),
                        observation.get("instance_id"),
                        source,
                        observation.get("kind"),
                        observation.get("metric_key"),
                        observation.get("subject_id"),
                        observation.get("subject_name"),
                        observation.get("status"),
                        payload,
                        payload);
        event(id, "OPENED", null);
        if (observation.get("instance_id") != null && !"CERTIFICATE".equals(observation.get("kind"))) {
            // 장애 등록과 함께 요청만 남긴다. 파일 조회는 커밋 후 별도로 처리한다.
            db.update("""
                    insert into log_events(project_id,instance_id,incident_id,log_id,source_name,retry_at)
                    select project_id,instance_id,?,log_id,name,now() from log_sources
                    where project_id=? and instance_id=? and enabled
                    """, id, observation.get("project_id"), observation.get("instance_id"));
        }
    }

    private void close(long id, String state) {
        db.update(
                """
                update incidents
                set state = ?
                    ,closed_at = now()
                    ,version = version + 1
                where
                    incident_id = ?
                """,
                state,
                id);
        event(id, state, null);
    }

    private void event(long id, String type, String note) {
        db.update(
                """
                insert into incident_events(
                    incident_id
                    ,actor
                    ,event_type
                    ,note)
                values (?, 'SYSTEM', ?, ?)
                """,
                id,
                type,
                note);
    }

    private static String text(Map<String, Object> row, String key) {
        return row.get(key) == null ? "" : row.get(key).toString();
    }
}
