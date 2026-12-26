package com.monitoring.agent.transport;

import com.monitoring.agent.collection.SnapshotPersistence;
import com.monitoring.agent.security.TokenCipher;
import java.util.Base64;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.ObjectMapper;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;

@Testcontainers
class CollectorRetentionPostgresTest {
    @Container
    static final PostgreSQLContainer<?> postgres =
            new PostgreSQLContainer<>("postgres:17.11-bookworm")
                    .withDatabaseName("retention").withUsername("hermes").withPassword("test-password");

    @Test
    void retainsMoreThanFiveThousandXlogsAndDeletesExpiredRowsInBatches() {
        Flyway.configure().dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword()).target("42").load().migrate();
        var db = new JdbcTemplate(new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword()));
        db.update("insert into projects(project_id,display_name) values ('sample','Sample')");
        db.update("""
                insert into instances(project_id,instance_id,display_name,agent_base_url,token_ciphertext,token_iv)
                values ('sample','prod','Prod','https://sample.example',decode('00','hex'),decode('00','hex'))
                """);
        db.update("""
                insert into collector_events(project_id,instance_id,kind,payload)
                select 'sample','prod','XLOG','{"started_at":123,"duration_ms":56,"method":"GET","status":200,"path":"/test","client_ip":"::1"}'::jsonb from generate_series(1,6000)
                """);
        db.update("""
                insert into collector_events(project_id,instance_id,kind,payload)
                select 'sample','prod','LOG','{}'::jsonb from generate_series(1,105)
                """);
        db.update("""
                insert into collector_events(project_id,instance_id,kind,payload,received_at)
                select 'sample','prod','XLOG','{"started_at":123,"duration_ms":56,"method":"GET","status":200,"path":"/test","client_ip":"::1"}'::jsonb,now()-interval '2 days' from generate_series(1,21500)
                """);
        Flyway.configure().dataSource(db.getDataSource()).load().migrate();
        assertEquals(27500L, db.queryForObject("select count(*) from xlog_events", Long.class));
        assertEquals("::1", db.queryForObject("select client_ip from xlog_events where id=1", String.class));
        assertEquals(105L, db.queryForObject("select count(*) from log_events", Long.class));
        assertEquals(27606L, db.queryForObject("select nextval('xlog_events_id_seq')", Long.class));
        assertEquals(6106L, db.queryForObject("select nextval('log_events_id_seq')", Long.class));
        var hub = new CollectorTransportHub(db,
                new TokenCipher(Base64.getEncoder().encodeToString(new byte[32])),
                new ObjectMapper(), mock(SnapshotPersistence.class), new TransactionTemplate(new DataSourceTransactionManager(db.getDataSource())), "", "", "");
        try {
            hub.cleanup();
            assertEquals(6000L, db.queryForObject("select count(*) from xlog_events where received_at>=now()-interval '1 day'", Long.class));
            assertEquals(1500L, db.queryForObject("select count(*) from xlog_events where received_at<now()-interval '1 day'", Long.class));
            assertEquals(100L, db.queryForObject("select count(*) from log_events", Long.class));
            hub.cleanup();
            assertEquals(6000L, db.queryForObject("select count(*) from xlog_events", Long.class));
            hub.storeXlogs("sample/prod", new ObjectMapper().readTree("""
                    [{"started_at":123,"duration_ms":9,"method":"GET","status":404,"path":"/missing"}]
                    """));
            assertEquals(1L, db.queryForObject("""
                    select count(*) from xlog_events where id>27605 and client_ip is null
                        and path='/missing' and status=404 and duration_ms=9
                    """, Long.class));
        } finally {
            hub.destroy();
        }
    }
}
