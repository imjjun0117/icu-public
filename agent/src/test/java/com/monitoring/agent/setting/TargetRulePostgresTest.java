package com.monitoring.agent.setting;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.monitoring.agent.dashboard.DashboardStatusCauseQuery;
import com.monitoring.agent.incident.IncidentMonitor;
import com.monitoring.agent.incident.IncidentQuery;
import com.monitoring.agent.metric.ThresholdResolver;
import com.monitoring.agent.setting.TargetRuleController.Kind;
import com.monitoring.agent.setting.TargetRuleController.Rule;
import jakarta.mail.internet.MimeMessage;
import java.util.List;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.ObjectMapper;

@Testcontainers
class TargetRulePostgresTest {
    @Container
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:17.11-bookworm");

    @Test
    void countsSamplesAndDeliversEachTypeOnce() {
        var source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
        var db = new JdbcTemplate(source);
        var tx = new TransactionTemplate(new DataSourceTransactionManager(source));
        var json = new ObjectMapper();
        var controller = new TargetRuleController(db,json);
        var monitor = new IncidentMonitor(db,new DashboardStatusCauseQuery(db,new ThresholdResolver(db)),json);
        Runnable scan = () -> tx.executeWithoutResult(ignored -> monitor.reconcile());
        db.update("insert into projects(project_id,display_name) values('p','Project')");
        db.update("""
            insert into instances(project_id,instance_id,display_name,agent_base_url,token_ciphertext,
                token_iv,last_seen_at,transport_mode)
            values ('p','i','Instance','https://test.invalid','\\x00','\\x00',now(),'WSS')
            """);
        db.update("""
            insert into check_definitions(project_id,instance_id,check_id,name,category,direction,discovered_at,last_seen_at)
            values('p','i','api','API','API','EXTERNAL',now(),now())
            """);
        var smtp = mock(SmtpSettingsController.class);
        var sender = spy(new JavaMailSenderImpl());
        doNothing().when(sender).send(any(MimeMessage.class));
        when(smtp.get()).thenReturn(new SmtpSettingsController.Settings("unused",587,"STARTTLS",false,
                "",false,"icu@example.org","ICU",true));
        when(smtp.sender(any())).thenReturn(sender);
        var dispatcher = new IncidentMail(db,json,smtp);
        var addresses = List.of("user@example.org","USER@example.org");
        var rule = new Rule("api",0,true,2,7000,2,null,List.of(
                new RuleMail("OPEN",false,addresses,null),
                new RuleMail("REMINDER",false,addresses,1),
                new RuleMail("RECOVERY",false,addresses,null)));
        assertEquals(1,controller.list("p",Kind.API,"i").targets().size());
        assertThrows(ResponseStatusException.class,()->controller.save("p",Kind.API,"other",rule));
        tx.executeWithoutResult(s -> {
            db.execute("set local hermes.actor='operator'");
            assertEquals(1,controller.save("p",Kind.API,"i",rule).changes().size());
        });
        assertThrows(ResponseStatusException.class,()->controller.save("p",Kind.API,"i",rule));
        sample(db,"UP",5500);
        sample(db,"DOWN",420);
        scan.run();
        scan.run();
        assertEquals(0,db.queryForObject("select count(*) from incidents",Integer.class));
        sample(db,"DOWN",310);
        scan.run();
        dispatcher.dispatch();
        dispatcher.dispatch();
        verify(sender).send(any(MimeMessage.class));
        db.update("update incidents set opened_at=now()-interval '2 minutes'");
        db.update("update incident_target_rules set mail_since=now()-interval '3 minutes'");
        dispatcher.dispatch();
        dispatcher.dispatch();
        verify(sender,times(2)).send(any(MimeMessage.class));
        sample(db,"UP",100);
        scan.run();
        dispatcher.dispatch();
        dispatcher.dispatch();
        verify(sender,times(3)).send(any(MimeMessage.class));
        sample(db,"UP",7300);
        sample(db,"UP",7900);
        scan.run();
        assertEquals("7000 ms 이상 2회 연속",db.queryForObject(
                "select first_observation->>'rule_reason' from incidents where closed_at is null",String.class));
        db.update("""
            insert into certificate_targets(project_id,hostname,port,sni_hostname)
            values('p','example.org',443,'example.org')
            """);
        dispatcher.dispatch();
        verify(sender,times(4)).send(any(MimeMessage.class));
        var notice = new RuleMail("NOTICE",false,addresses,30);
        assertThrows(IllegalArgumentException.class,()->RuleMail.validate(List.of(notice),true,30));
        var cert = new Rule("1",0,false,null,null,null,null,List.of(notice));
        controller.save("p",Kind.SSL,null,cert);
        db.update("""
            insert into certificate_latest(certificate_target_id,not_after,days_remaining,chain_valid,hostname_valid,status,checked_at)
            values(1,now()+interval '20 days',20,true,true,'UP',now())
            """);
        dispatcher.dispatch();
        dispatcher.dispatch();
        verify(sender,times(5)).send(any(MimeMessage.class));
        controller.save("p",Kind.SSL,null,new Rule("1",1,true,2,null,null,7,List.of(notice)));
        db.update("update certificate_latest set checked_at=now(),chain_valid=false");
        scan.run();
        scan.run();
        assertEquals(0,db.queryForObject("select count(*) from incidents where kind='CERTIFICATE'",Integer.class));
        db.update("update certificate_latest set checked_at=now()");
        scan.run();
        var inbox = new IncidentQuery(db,json).inbox("p","i","ALL",7,0,10);
        assertEquals(3,json.valueToTree(inbox).path("total").asInt());
        db.update("update certificate_targets set hostname='changed.example.org'");
        assertTrue(controller.list("p",Kind.SSL,null).targets().getFirst().get("mail").equals(List.of()));
    }

    private static void sample(JdbcTemplate db,String status,int duration) {
        db.update("""
            insert into check_results_latest(project_id,instance_id,check_id,status,duration_ms,checked_at,central_received_at)
            values('p','i','api','DOWN',?,now(),now())
            on conflict(project_id,instance_id,check_id) do update set duration_ms=excluded.duration_ms,checked_at=now()
            """,duration);
        db.update("""
            insert into check_result_samples(project_id,instance_id,check_id,checked_at,status,check_status,duration_ms)
            select project_id,instance_id,check_id,checked_at,status,?,duration_ms from check_results_latest
            """,status);
    }
}
