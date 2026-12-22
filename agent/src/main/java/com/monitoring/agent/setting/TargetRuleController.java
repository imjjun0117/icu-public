package com.monitoring.agent.setting;

import com.monitoring.agent.security.ProjectAccess;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/incident-rules")
public class TargetRuleController {
    @Value("${hermes.check.external-interval-ms:86400000}")
    private long externalIntervalMs = 86400000;
    private final JdbcTemplate db;
    private final ObjectMapper json;

    public TargetRuleController(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    enum Kind { RESOURCE, API, SSL }
    record Rule(String id, int revision, Boolean enabled, Integer failures, Integer latencyMs,
                Integer slowCount, Integer expiryDays, List<RuleMail> mail) {}
    record Workspace(List<Map<String,Object>> targets, List<Map<String,Object>> changes,
                     int managerCount, boolean smtpEnabled) {}

    private void scope(String project, Kind kind, String instance) {
        if ((kind == Kind.SSL) != (instance == null)
                || !Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from projects p where p.project_id=? and __ACCESS__
                    and (?::text is null or exists (select 1 from instances i
                        where i.project_id=p.project_id and i.instance_id=?)))
                """.replace("__ACCESS__", ProjectAccess.sql("p.project_id")),
                Boolean.class, project, instance, instance))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    @GetMapping
    Workspace list(@PathVariable("projectId") String project, @RequestParam("kind") Kind kind,
                   @RequestParam(value="instanceId", required=false) String instance) {
        scope(project, kind, instance);
        var targets = switch (kind) {
            case RESOURCE -> List.<Map<String,Object>>of();
            case API -> db.queryForList("""
                select d.check_id id, d.name, d.monitoring_enabled available,
                    case when d.automatic_enabled and i.api_checks_enabled
                        then coalesce(d.check_interval_seconds, case when d.direction='EXTERNAL' then ? else 300 end) end as interval_seconds,
                    s.duration_ms, s.checked_at, coalesce(a.check_status,s.status) status,
                    coalesce(r.enabled,false) enabled, coalesce(r.revision,0) revision,
                    r.failures, r.latency_ms as "latencyMs", r.slow_count as "slowCount",
                    coalesce(r.mail,'[]')::text mail
                from check_definitions d join instances i using(project_id,instance_id)
                left join check_results_latest s using(project_id,instance_id,check_id)
                left join check_result_samples a using(project_id,instance_id,check_id,checked_at)
                left join incident_target_rules r using(project_id,instance_id,check_id)
                where d.project_id=? and d.instance_id=? and d.category='API' and d.enabled
                order by d.name,d.check_id
                """, externalIntervalMs/1000, project, instance);
            case SSL -> db.queryForList("""
                select t.certificate_target_id::text id, t.hostname as name, t.port, t.sni_hostname,
                    t.enabled available, t.check_interval_minutes*60 interval_seconds,
                    c.checked_at,c.days_remaining,c.not_after,c.status,
                    coalesce(r.enabled,false) enabled, coalesce(r.revision,0) revision,
                    r.failures,r.expiry_days as "expiryDays",coalesce(r.mail,'[]')::text mail
                from certificate_targets t left join certificate_latest c using(certificate_target_id)
                left join incident_target_rules r using(project_id,certificate_target_id)
                where t.project_id=? order by t.hostname,t.port,t.certificate_target_id
                """, project);
        };
        for (var row : targets) {
            row.put("mail", RuleMail.read(json, row.get("mail")));
        }
        var changes = db.queryForList("""
                select occurred_at,actor,coalesce(after_values,before_values)->>'enabled' as enabled,
                    coalesce(after_values,before_values)->>? as id
                from audit_log where project_id=? and entity_type=?
                    and (coalesce(after_values,before_values)->>'instance_id') is not distinct from ?::text
                order by occurred_at desc,audit_id desc limit 30
                """, switch (kind) {
                    case API -> "check_id";
                    case SSL -> "certificate_target_id";
                    case RESOURCE -> "metric_key";
                }, project, kind == Kind.RESOURCE ? "instance_incident_rules" : "incident_target_rules", instance);
        return new Workspace(targets, changes, IncidentMail.managers(db,project).size(),
                Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from smtp_settings where enabled)", Boolean.class)));
    }

    @PutMapping
    @Transactional
    Workspace save(@PathVariable("projectId") String project, @RequestParam("kind") Kind kind,
                   @RequestParam(value="instanceId", required=false) String instance, @RequestBody Rule rule) {
        scope(project, kind, instance);
        boolean ssl = kind == Kind.SSL;
        validate(kind, rule);

        var ids = ssl ? db.queryForList("""
                select certificate_target_id from certificate_targets
                where project_id=? and certificate_target_id::text=? for update
                """, Long.class, project,rule.id()) : db.queryForList("""
                select 1 from check_definitions where project_id=? and instance_id=?
                    and check_id=? and enabled and category='API' for update
                """, Long.class,project,instance,rule.id());
        if (ids.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        Long cert = ssl ? ids.getFirst() : null;
        String check = ssl ? null : rule.id();
        String mail = json.writeValueAsString(rule.mail());
        int changed = rule.revision()==0 ? db.update("""
                insert into incident_target_rules
                    (project_id,instance_id,check_id,certificate_target_id,enabled,failures,latency_ms,slow_count,expiry_days,mail)
                values (?,?,?,?,?,?,?,?,?,?::jsonb) on conflict do nothing
                """,project,instance,check,cert,rule.enabled(),rule.failures(),rule.latencyMs(),
                rule.slowCount(),rule.expiryDays(),mail)
                : db.update("""
                update incident_target_rules set enabled=?,failures=?,latency_ms=?,slow_count=?,
                    expiry_days=?,mail=?::jsonb,revision=revision+1,
                    changed_at=case when (enabled,failures,latency_ms,slow_count,expiry_days)
                        is distinct from (?,?,?,?,?) then now() else changed_at end,
                    mail_since=case when mail is distinct from ?::jsonb then now() else mail_since end
                where project_id=? and revision=? and (certificate_target_id=? or (instance_id=? and check_id=?))
                """,rule.enabled(),rule.failures(),rule.latencyMs(),rule.slowCount(),rule.expiryDays(),mail,
                rule.enabled(),rule.failures(),rule.latencyMs(),rule.slowCount(),rule.expiryDays(),mail,
                project,rule.revision(),cert,instance,check);
        if (changed == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "INCIDENT_RULE_CHANGED");
        }
        return list(project,kind,instance);
    }

    private static void validate(Kind kind, Rule rule) {
        boolean ssl = kind == Kind.SSL;
        boolean hasCondition = rule.failures() != null || rule.expiryDays() != null || rule.latencyMs() != null;
        boolean incompleteLatency = (rule.slowCount() == null) != (rule.latencyMs() == null);
        boolean wrongTarget = ssl ? rule.latencyMs() != null : rule.expiryDays() != null;
        if (kind == Kind.RESOURCE
                || rule.id() == null
                || rule.enabled() == null
                || rule.revision() < 0
                || rule.mail() == null
                || !within(rule.failures(), 1, 10)
                || !within(rule.expiryDays(), 0, 365)
                || !within(rule.latencyMs(), 1, 600000)
                || !within(rule.slowCount(), 1, 10)
                || incompleteLatency
                || wrongTarget
                || (rule.enabled() && !hasCondition)) {
            throw new IllegalArgumentException("INCIDENT_RULE_INVALID");
        }
        RuleMail.validate(rule.mail(), ssl, rule.enabled() ? rule.expiryDays() : null);
    }

    private static boolean within(Integer n, int min, int max) {
        return n == null || n >= min && n <= max;
    }
}
