package com.monitoring.agent.transport;

import com.monitoring.agent.collection.SnapshotPersistence;
import com.monitoring.agent.security.TokenCipher;
import java.util.Base64;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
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
        Flyway.configure().dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword()).load().migrate();
        var db = new JdbcTemplate(new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword()));
        db.update("insert into projects(project_id,display_name) values ('sample','Sample')");
        db.update("""
                insert into instances(project_id,instance_id,display_name,agent_base_url,token_ciphertext,token_iv)
                values ('sample','prod','Prod','https://sample.example',decode('00','hex'),decode('00','hex'))
                """);
        db.update("""
                insert into collector_events(project_id,instance_id,kind,payload)
                select 'sample','prod','XLOG','{}'::jsonb from generate_series(1,6000)
                """);
        db.update("""
                insert into collector_events(project_id,instance_id,kind,payload)
                select 'sample','prod','LOG','{}'::jsonb from generate_series(1,105)
                """);
        db.update("""
                insert into collector_events(project_id,instance_id,kind,payload,received_at)
                select 'sample','prod','XLOG','{}'::jsonb,now()-interval '2 days' from generate_series(1,21500)
                """);
        var hub = new CollectorTransportHub(db,
                new TokenCipher(Base64.getEncoder().encodeToString(new byte[32])),
                new ObjectMapper(), mock(SnapshotPersistence.class), mock(TransactionTemplate.class), "", "", "");
        try {
            hub.cleanup();
            assertEquals(6000L, db.queryForObject("select count(*) from collector_events where kind='XLOG' and received_at>=now()-interval '1 day'", Long.class));
            assertEquals(1500L, db.queryForObject("select count(*) from collector_events where received_at<now()-interval '1 day'", Long.class));
            assertEquals(100L, db.queryForObject("select count(*) from collector_events where kind='LOG'", Long.class));
            hub.cleanup();
            assertEquals(6000L, db.queryForObject("select count(*) from collector_events where kind='XLOG'", Long.class));
        } finally {
            hub.destroy();
        }
    }
}
