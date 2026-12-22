package com.monitoring.agent.setting;

import java.util.List;
import java.util.Locale;
import java.util.TreeSet;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
class IncidentMail {
    private static final org.slf4j.Logger log = LoggerFactory.getLogger(IncidentMail.class);
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final SmtpSettingsController smtp;
    private final AtomicBoolean running = new AtomicBoolean();

    IncidentMail(JdbcTemplate db, ObjectMapper json, SmtpSettingsController smtp) {
        this.db = db;
        this.json = json;
        this.smtp = smtp;
    }

    static List<String> managers(JdbcTemplate db, String project) {
        return db.queryForList("""
                select distinct lower(trim(u.email)) from user_project_access a
                join app_users u using(username) join app_roles r on r.role_id=u.role
                join role_menu_permissions m on m.role=u.role and m.menu_id='incidents'
                join app_menus n using(menu_id)
                where a.project_id=? and u.enabled and r.enabled and r.base_role='OPERATOR'
                    and m.can_write and n.enabled and trim(u.email)<>''
                """,String.class,project);
    }

    @Scheduled(fixedDelay=15000, initialDelay=20000)
    void schedule() {
        // SMTP 연결 지연이 수집·장애 판정 스케줄을 막지 않게 한다.
        if (!running.compareAndSet(false,true)) return;
        Thread.startVirtualThread(() -> {
            try {
                dispatch();
            } catch (RuntimeException ex) {
                log.warn("장애 메일 발송 작업 실패 ({})",ex.getClass().getSimpleName());
            } finally {
                running.set(false);
            }
        });
    }

    void dispatch() {
        if (!Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from incident_target_rules where mail<>'[]')
                    or exists(select 1 from instance_incident_rules where enabled and mail<>'[]')
                """,Boolean.class))) return;
        var s = smtp.get();
        if (!s.enabled()) return;
        var rows = db.queryForList("""
            with events as (
                select i.project_id, i.incident_id::text event_key,
                    concat_ws(' / ',i.instance_id,i.subject_name,i.metric_key) target,
                    i.opened_at, i.closed_at, i.resolution, i.state,
                    coalesce(t.mail,r.mail) mail,i.first_observation->>'rule_reason' reason
                from incidents i join projects p using(project_id)
                left join instance_incident_rules r on i.kind in ('METRIC','COLLECTION')
                    and i.project_id=r.project_id and i.instance_id=r.instance_id
                    and r.metric_key=coalesce(i.metric_key,'COLLECTION') and r.enabled
                left join incident_target_rules t on t.project_id=i.project_id and t.enabled and
                    ((i.kind='CHECK' and t.instance_id=i.instance_id and t.check_id=i.subject_id)
                    or (i.kind='CERTIFICATE' and t.certificate_target_id::text=i.subject_id))
                where p.enabled and (i.closed_at is null or i.closed_at>now()-interval '1 hour')
                    and i.opened_at>=coalesce(t.mail_since,r.mail_since)
                    and (i.first_observation->>'rule_reason' is not null
                        or i.first_observation->>'duration_minutes' is not null)
            )
            select project_id,event_key,target,reason,entry::text config from events
            cross join lateral jsonb_array_elements(mail) entry
            where case entry->>'type'
                when 'OPEN' then closed_at is null and resolution is null and opened_at>now()-interval '1 hour'
                when 'REMINDER' then closed_at is null and resolution is null
                    and now() >= opened_at+(entry->>'delay')::int*interval '1 minute'
                when 'RECOVERY' then state='RECOVERED' and resolution is distinct from 'FALSE_POSITIVE'
                else false end
            union all
            select t.project_id, concat('ssl/',t.certificate_target_id,'/',extract(epoch from c.not_after)),
                concat(t.hostname,':',t.port), concat('만료일 ',(c.not_after at time zone 'Asia/Seoul')::date),
                entry::text from incident_target_rules r join certificate_targets t using(project_id,certificate_target_id)
            join certificate_latest c using(certificate_target_id) join projects p using(project_id)
            cross join lateral jsonb_array_elements(r.mail) entry
            where p.enabled and t.enabled and entry->>'type'='NOTICE' and c.not_after>now()
                and c.days_remaining between 1 and (entry->>'delay')::int
                and (not r.enabled or r.expiry_days is null or c.days_remaining>r.expiry_days)
            """);
        if (rows.isEmpty()) return;
        var sender = smtp.sender(new SmtpSettingsController.Write(s.host(),s.port(),s.security(),
                s.authentication(),s.username(),null,s.senderEmail(),s.senderName(),true));
        for (var row : rows) {
            String project = row.get("project_id").toString();
            var config = json.readValue(row.get("config").toString(),RuleMail.class);
            var recipients = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
            recipients.addAll(config.addresses());
            if (config.managers()) recipients.addAll(managers(db,project));
            String title = switch (config.type()) {
                case "OPEN" -> "장애 발생";
                case "REMINDER" -> "미처리 재알림";
                case "RECOVERY" -> "정상 복구";
                case "NOTICE" -> "인증서 만료 사전 안내";
                default -> throw new IllegalArgumentException();
            };
            for (String address : recipients) {
                Object[] key = {row.get("event_key"),config.type(),address.toLowerCase(Locale.ROOT)};
                // SMTP 수락 후 연결이 끊겨도 같은 메일을 반복 발송하지 않는다.
                if (db.update("""
                        insert into incident_mail_delivery(event_key,mail_type,recipient)
                        values(?,?,?) on conflict do nothing
                        """,key)==0) continue;
                try {
                    SmtpSettingsController.validateEmail(address);
                    var message = sender.createMimeMessage();
                    var helper = new MimeMessageHelper(message,"UTF-8");
                    helper.setFrom(s.senderEmail(),s.senderName());
                    helper.setTo(address);
                    helper.setSubject("[ICU] " + project + " · " + title);
                    helper.setText(title + "\n" + project + " / " + row.get("target")
                            + (row.get("reason")==null ? "" : "\n" + row.get("reason")),false);
                    sender.send(message);
                    db.update("update incident_mail_delivery set sent=true where event_key=? and mail_type=? and recipient=?",key);
                } catch (Exception ex) {
                    log.warn("장애 메일 발송 실패 event={} type={}",key[0],key[1]);
                }
            }
        }
    }
}
