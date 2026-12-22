package com.monitoring.agent.metric;

import static org.junit.jupiter.api.Assertions.*;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers
class HistoryRollupPostgresTest {
    @Container
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:17.11-bookworm");

    @Test
    void backfillsRetriesPreservesEvidenceAndWeightsDailyValuesInKoreanTime() {
        var ds = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(ds).load().migrate();
        var db = new JdbcTemplate(ds);
        var job = new HistoryRollupJob(db, new TransactionTemplate(new DataSourceTransactionManager(ds)));
        db.update("insert into projects(project_id,display_name) values ('sample','Sample')");
        db.update("""
                insert into instances(project_id,instance_id,display_name,agent_base_url,token_ciphertext,token_iv)
                values ('sample','prod','Prod','https://sample.example',decode('00','hex'),decode('00','hex'))
                """);
        var zone = ZoneId.of("Asia/Seoul");
        var today = LocalDate.now(zone);
        var day = today.minusDays(8).atStartOfDay(zone);
        var midnight = Timestamp.from(day.toInstant());
        db.update("""
                insert into instance_metric_samples(project_id,instance_id,sampled_at,system_cpu_ratio,heap_used_bytes,heap_max_bytes)
                select 'sample','prod',?::timestamptz + m*interval '1 minute',cpu,used,capacity
                from (values (-1,0.1,1,10),(0,0.2,2,10),(15,0.8,4,40),(30,0.8,null,10),
                             (1440,0.7,7,10)) samples(m,cpu,used,capacity)
                """, midnight);
        db.update("""
                insert into disk_samples(project_id,instance_id,path_id,sampled_at,used_bytes,total_bytes)
                select project_id,instance_id,path,sampled_at,10,100 from instance_metric_samples
                cross join (values ('a'),('b')) paths(path)
                """);
        db.update("""
                insert into db_pool_samples(project_id,instance_id,pool_id,sampled_at,active,max_size)
                select project_id,instance_id,'main',sampled_at,1,10 from instance_metric_samples
                """);
        db.update("""
                insert into incidents(project_id,instance_id,source_key,kind,severity,opened_at,
                                      first_observation,latest_observation)
                select 'sample','prod',m::text,'METRIC','DOWN',?::timestamptz + m*interval '1 minute','{}','{}'
                from (values (0),(30)) times(m)
                """, midnight);

        // 집계 저장 후 원본 변경이 실패하더라도 두 테이블 모두 원래 상태여야 한다.
        db.execute("alter table instance_metric_samples add constraint fail_test check (not rolled_up)");
        assertThrows(org.springframework.dao.DataIntegrityViolationException.class, () -> job.compact(today));
        assertEquals(0, count(db, "resource_rollups"));
        assertEquals(5, count(db, "instance_metric_samples"));
        db.execute("alter table instance_metric_samples drop constraint fail_test");
        job.compact(today);
        job.compact(today);
        assertEquals(12, count(db, "resource_rollups where minutes=30"));
        assertEquals(1, count(db, "instance_metric_samples where not rolled_up"));
        assertEquals(4, count(db, "instance_metric_samples where rolled_up"));
        assertEquals(8, count(db, "disk_samples where rolled_up"));
        assertEquals(4, count(db, "db_pool_samples where rolled_up"));
        assertEquals(1, count(db, """
                resource_rollups where stats->'system_cpu_ratio'->>'avg' is not null
                and (stats->'system_cpu_ratio'->>'avg')::numeric=0.5
                and (stats->'heap_ratio'->>'avg')::numeric=0.15 and sample_count=2
                """));

        db.update("""
                update incidents set resolution='FALSE_POSITIVE',resolved_at=now(),
                    resolved_by='test',resolution_note='noise' where source_key='0'
                """);
        job.compact(today);
        for (String table : List.of("instance_metric_samples", "db_pool_samples", "disk_samples")) {
            assertEquals(table.equals("disk_samples") ? 4 : 2, count(db, table + " where rolled_up"));
        }
        assertEquals(12, count(db, "resource_rollups"));
        job.compact(today.plusDays(23));
        job.compact(today.plusDays(23));
        assertEquals(8, count(db, "resource_rollups where minutes=1440"));
        assertEquals(4, count(db, "resource_rollups where minutes=30"));
        assertEquals(1, db.queryForObject("""
                select count(*) from resource_rollups where sampled_at=? and minutes=1440
                  and source_table='instance_metric_samples' and sample_count=3
                  and (stats->'system_cpu_ratio'->>'avg')::numeric=0.6
                  and (stats->'system_cpu_ratio'->>'min')::numeric=0.2
                  and (stats->'system_cpu_ratio'->>'max')::numeric=0.8
                  and (stats->'system_cpu_ratio'->>'max_at')::timestamptz=?
                  and (stats->'heap_ratio'->>'count')::int=2
                  and (stats->'heap_ratio'->>'avg')::numeric=0.15
                """, Integer.class, midnight, Timestamp.from(day.plusMinutes(15).toInstant())));
        db.update("update resource_rollups set sampled_at=sampled_at-interval '370 days'");
        db.update("update instance_metric_samples set sampled_at=sampled_at-interval '370 days'");
        new RetentionJob(db).removeExpired();
        assertEquals(0, count(db, "resource_rollups"));
        assertEquals(0, count(db, "instance_metric_samples"));
        assertEquals(2, count(db, "incidents"));
    }

    private int count(JdbcTemplate db, String from) {
        return db.queryForObject("select count(*) from " + from, Integer.class);
    }
}
