package com.monitoring.agent.resource;

import com.monitoring.agent.collection.SnapshotPersistence;
import com.monitoring.agent.metric.ThresholdResolver;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

@Testcontainers
class ResourceHistoryPostgresTest {
    @Container
    static final PostgreSQLContainer<?> postgres =
            new PostgreSQLContainer<>("postgres:17.11-bookworm")
                    .withDatabaseName("resource_history")
                    .withUsername("hermes")
                    .withPassword("test-password")
                    .withStartupTimeout(Duration.ofSeconds(60));
    private JdbcTemplate db;
    private Instant first;

    @Test
    void recordsMemoryBasisChangeWithoutRewritingHistoryOrCountingSwapAsRam() {
        var beans = new DefaultListableBeanFactory();
        beans.registerSingleton("db", db);
        beans.registerSingleton("transaction",
                new TransactionTemplate(new DataSourceTransactionManager(db.getDataSource())));
        beans.registerSingleton("thresholds", new ThresholdResolver(db));
        var persistence = beans.createBean(SnapshotPersistence.class);
        var json = new ObjectMapper();
        var info = json.readTree("{\"checks\":[]}");
        var snapshot = json.createObjectNode();
        snapshot.put("observed_at", first.toString());
        snapshot.putObject("jvm").put("heap_used_bytes", 10).put("heap_max_bytes", 100);
        snapshot.putArray("collection_errors");
        var system = snapshot.putObject("system");
        system.put("system_cpu_ratio", 0.1)
                .put("physical_memory_total_bytes", 31996L << 20)
                .put("physical_memory_used_bytes", 31725L << 20);
        var disk = system.putArray("disks").addObject().put("path_id","vol").put("path_display","app")
                .put("total_bytes",1000).put("used_bytes",300);
        var query = new ResourceQuery(db);
        persistence.save("sample", "prod", info, snapshot, first.plusSeconds(35));
        var legacy = (Map<?, ?>) query.resources("sample", "prod", "15m", 100).get("latest");
        assertEquals("DOWN", legacy.get("status"));
        assertNull(legacy.get("swap_used_bytes"));

        assertEquals(700L, db.queryForObject("select available_bytes from disk_latest", Long.class));
        disk.put("used_bytes",250).put("available_bytes",700);
        system.put("memory_basis", "MEM_AVAILABLE")
                .put("physical_memory_used_bytes", 20145L << 20)
                .put("swap_used_bytes", 4189L << 20)
                .put("swap_total_bytes", 4194L << 20);
        persistence.save("sample", "prod", info, snapshot, first.plusSeconds(40));
        persistence.save("sample", "prod", info, snapshot, first.plusSeconds(45));
        var latest = (Map<?, ?>) query.resources("sample", "prod", "15m", 100).get("latest");
        assertEquals("UP", latest.get("status"));
        assertEquals(250L, db.queryForObject("select used_bytes from disk_latest", Long.class));
        assertEquals(700L, db.queryForObject("select available_bytes from disk_latest", Long.class));
        assertEquals(3, db.queryForObject("select count(*) from disk_samples where path_id='vol' and available_bytes=700", Integer.class));
        assertEquals("MEM_AVAILABLE", latest.get("memory_basis"));
        assertEquals(first.plusSeconds(40), Instant.parse((String) latest.get("memory_basis_changed_at")));
        assertEquals(4189L << 20, latest.get("swap_used_bytes"));
        assertEquals(4194L << 20, latest.get("swap_total_bytes"));
        assertEquals(List.of(31725L << 20, 20145L << 20, 20145L << 20),
                db.queryForList("""
                        select physical_memory_used_bytes from instance_metric_samples
                        where physical_memory_used_bytes is not null order by sampled_at
                        """, Long.class));
    }

    @BeforeEach
    void seed() {
        var flyway =
                Flyway.configure()
                        .dataSource(
                                postgres.getJdbcUrl(),
                                postgres.getUsername(),
                                postgres.getPassword())
                        .cleanDisabled(false)
                        .load();
        flyway.clean();
        flyway.migrate();
        db =
                new JdbcTemplate(
                        new DriverManagerDataSource(
                                postgres.getJdbcUrl(),
                                postgres.getUsername(),
                                postgres.getPassword()));
        db.update("insert into projects(project_id,display_name) values ('sample','Sample')");
        db.update("""
                insert into instances(
                    project_id,instance_id,display_name,agent_base_url,token_ciphertext,token_iv)
                values ('sample','prod','Prod','https://sample.example',decode('00','hex'),decode('00','hex'))
                """);
        first =
                db.queryForObject(
                                "select date_trunc('minute',now()) - interval '2 minutes'",
                                Timestamp.class)
                        .toInstant();
        for (int index = 0; index < 3; index++) {
            Timestamp time = Timestamp.from(first.plusSeconds(index * 15L));
            db.update("""
                    insert into instance_metric_samples(sampled_at,project_id,instance_id,system_cpu_ratio)
                    values (?,'sample','prod',?)
                    """, time, index == 1 ? .95 : .1);
            for (String path : List.of("data", "webapp")) {
                db.update("""
                        insert into disk_samples(sampled_at,project_id,instance_id,path_id,used_bytes,total_bytes)
                        values (?,'sample','prod',?, ?,100)
                        """, time, path, 10 + index);
            }
            for (String pool : List.of("main", "report")) {
                db.update("""
                        insert into db_pool_samples(sampled_at,project_id,instance_id,pool_id,active,max_size)
                        values (?,'sample','prod',?,?,10)
                        """, time, pool, index);
            }
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void dailyChartKeepsAllActualTimesAndPeakValuesWithinOneMinute() {
        var result = new ResourceQuery(db).resources("sample", "prod", "24h", 20000);
        var history = (List<Map<String, Object>>) result.get("history");
        assertEquals(3, history.size());
        assertEquals(.95, ((Number) history.get(1).get("system_cpu_ratio")).doubleValue());
        assertEquals(first, ((Timestamp) history.get(0).get("sampled_at")).toInstant());
        assertEquals(
                first.plusSeconds(15),
                ((Timestamp) history.get(1).get("sampled_at")).toInstant());
        assertEquals(
                first.plusSeconds(30),
                ((Timestamp) history.get(2).get("sampled_at")).toInstant());
        assertEquals(6, ((List<?>) result.get("disk_history")).size());
        var pools = new ResourceQuery(db).pools("sample", "prod", "24h", 20000);
        assertEquals(6, ((List<?>) pools.get("history")).size());
    }

    @Test
    void liveRangesKeepActualResourceDiskAndPoolSamples() {
        for (String period : List.of("5m", "15m", "1h")) {
            var result = new ResourceQuery(db).resources("sample", "prod", period, 20000);
            assertEquals(3, ((List<?>) result.get("history")).size());
            assertEquals(6, ((List<?>) result.get("disk_history")).size());
            var pools = new ResourceQuery(db).pools("sample", "prod", period, 20000);
            assertEquals(6, ((List<?>) pools.get("history")).size());
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void responseLimitAppliesToEachDiskAndPoolSeparately() {
        var result = new ResourceQuery(db).resources("sample", "prod", "24h", 2);
        assertEquals(2, ((List<?>) result.get("history")).size());
        var disks = (List<Map<String, Object>>) result.get("disk_history");
        assertEquals(4, disks.size());
        assertEquals(2, disks.stream().filter(row -> "data".equals(row.get("path_id"))).count());
        var pools = new ResourceQuery(db).pools("sample", "prod", "24h", 2);
        assertEquals(4, ((List<?>) pools.get("history")).size());
    }

    @Test
    @SuppressWarnings("unchecked")
    void mixesSummariesWithLiveDataButDoesNotRepeatIncidentEvidence() {
        db.update("""
                insert into instance_metric_samples(project_id,instance_id,sampled_at,system_cpu_ratio,rolled_up)
                values ('sample','prod',now()-interval '12 days',0.99,true)
                """);
        db.update("""
                insert into resource_rollups(project_id,instance_id,source_table,subject_id,sampled_at,minutes,sample_count,stats)
                values ('sample','prod','instance_metric_samples','',now()-interval '12 days',30,3,
                        '{"system_cpu_ratio":{"avg":0.42,"max":0.99,"min":0.1,"sum":1.26,"count":3}}'),
                       ('sample','prod','db_pool_samples','main',now()-interval '12 days',30,5,
                        '{"active":{"avg":2.4},"pool_ratio":{"avg":0.24}}'),
                       ('sample','prod','disk_samples','data',now()-interval '45 days',1440,6,
                        '{"used_bytes":{"avg":123}}')
                """);
        var query = new ResourceQuery(db);
        var month = query.resources("sample", "prod", "30d", 20000);
        var history = (List<Map<String, Object>>) month.get("history");
        assertEquals(2, history.size());
        var summary = history.get(0);
        assertEquals(3, ((JsonNode) summary.get("rollup")).get("samples").asInt());
        var merged = (List<Map<String, Object>>) query.resources("sample", "prod", "30d", 1).get("history");
        assertEquals(1, merged.size());
        JsonNode rollup = (JsonNode) merged.get(0).get("rollup");
        assertEquals(6, rollup.get("samples").asInt());
        assertEquals(6, rollup.at("/stats/system_cpu_ratio/count").asInt());
        assertEquals(2.41 / 6, rollup.at("/stats/system_cpu_ratio/avg").asDouble(), 1e-9);
        assertEquals(.99, rollup.at("/stats/system_cpu_ratio/max").asDouble());
        assertEquals(.42, ((Number) summary.get("system_cpu_ratio")).doubleValue());
        assertEquals(.99, ((JsonNode) summary.get("rollup"))
                .at("/stats/system_cpu_ratio/max").asDouble());
        assertEquals(0, ((List<Map<String, Object>>) month.get("disk_history")).stream()
                .filter(row -> ((Timestamp) row.get("sampled_at")).toInstant().isBefore(first)).count());
        var year = query.resources("sample", "prod", "365d", 20000);
        assertEquals(1, ((List<Map<String, Object>>) year.get("disk_history")).stream()
                .filter(row -> ((Timestamp) row.get("sampled_at")).toInstant().isBefore(first) && "data".equals(row.get("path_id"))).count());
        var pools = (List<Map<String, Object>>) query.pools("sample", "prod", "30d", 20000).get("history");
        assertEquals(1, pools.stream().filter(row -> ((Timestamp) row.get("sampled_at")).toInstant().isBefore(first)
                && "main".equals(row.get("pool_id"))).count());
    }

    @Test
    @SuppressWarnings("unchecked")
    void chartRetainsEachPeakTimeAndUsesPerSampleRatios() {
        db.update("""
                update instance_metric_samples set physical_memory_total_bytes=case when sampled_at=? then 100 else 200 end,
                   physical_memory_used_bytes=80 where project_id='sample'
                """, Timestamp.from(first));
        var query = new ResourceQuery(db);
        var rows = (List<Map<String, Object>>) query.resources("sample", "prod", "7d", 1).get("history");
        var stats = ((JsonNode) rows.get(0).get("rollup")).get("stats");
        assertEquals(.95, stats.at("/system_cpu_ratio/max").asDouble());
        assertEquals(first.plusSeconds(15), Instant.parse(stats.at("/system_cpu_ratio/max_at").asString()));
        assertEquals(first, Instant.parse(stats.at("/memory_ratio/max_at").asString()));
        assertEquals(1.6 / 3, stats.at("/memory_ratio/avg").asDouble(), 1e-9);
        assertEquals(0, stats.at("/process_cpu_ratio/count").asInt());
        assertNull(rows.get(0).get("process_cpu_ratio"));
        var pools = (List<Map<String, Object>>) query.pools("sample", "prod", "7d", 1).get("history");
        assertEquals(2, pools.size());
        assertEquals(.2, ((JsonNode) pools.get(0).get("rollup")).at("/stats/pool_ratio/max").asDouble());
    }

    @Test
    void longRangeKeepsExistingDisplayLimitWithoutDeletingRawSamples() {
        var result = new ResourceQuery(db).resources("sample", "prod", "365d", 1000);
        assertEquals(1, ((List<?>) result.get("history")).size());
        assertEquals(2, ((List<?>) result.get("disk_history")).size());
        assertEquals(
                3,
                db.queryForObject("select count(*) from instance_metric_samples", Integer.class));
    }
}
