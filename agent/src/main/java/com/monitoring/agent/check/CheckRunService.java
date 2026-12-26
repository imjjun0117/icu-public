package com.monitoring.agent.check;

import com.monitoring.agent.collection.CollectorClient;
import com.monitoring.agent.collection.SsrfGuard;
import com.monitoring.agent.security.TokenCipher;
import java.sql.SQLException;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

// 점검 실행 등록 및 중복·대기열 제한
@Component
public final class CheckRunService implements DisposableBean {
    public enum Submission {
        ACCEPTED,
        ALREADY_RUNNING,
        QUEUE_FULL
    }

    @Autowired
    private com.monitoring.agent.transport.CollectorTransportHub transport;
    @Autowired
    private ManagedApiService managed;
    private final ObjectMapper json;
    private final JdbcTemplate db;
    private final TokenCipher cipher;
    private final CheckResultStore store;
    private final CheckPollingJob polling;
    private final ThreadPoolExecutor executor;
    private final Set<String> running = ConcurrentHashMap.newKeySet();

    @Autowired
    CheckRunService(
            JdbcTemplate db,
            TokenCipher cipher,
            CheckResultStore store,
            ObjectMapper json,
            @Value("${hermes.agent-allowed-cidrs:}") String cidrs,
            @Value("${hermes.agent-allowed-hosts:}") String hosts,
            @Value("${hermes.check.threads:5}") int threads,
            @Value("${hermes.check.queue-capacity:100}") int queueCapacity,
            @Value("${hermes.check.poll-interval-ms:1000}") long pollInterval,
            @Value("${hermes.check.max-polls:15}") int maxPolls,
            @Value("${hermes.agent-allowlist-file:}") String allowlistFile) {
        this.db = db;
        this.json = json;
        this.cipher = cipher;
        this.store = store;
        CollectorClient client = new CollectorClient(new SsrfGuard(cidrs, hosts, allowlistFile));
        this.polling =
                new CheckPollingJob(
                        new CheckPollingJob.Gateway() {
                            @Override
                            public byte[] runChecks(String base, String token, String body)
                                    throws Exception {
                                client.setTransport(transport);
                                return client.runChecks(base, token, body);
                            }

                            @Override
                            public byte[] getResults(String base, String token, String jobId)
                                    throws Exception {
                                client.setTransport(transport);
                                return client.getResults(base, token, jobId);
                            }
                        },
                        json,
                        pollInterval,
                        maxPolls);
        this.executor =
                new ThreadPoolExecutor(
                        threads,
                        threads,
                        0L,
                        TimeUnit.MILLISECONDS,
                        new ArrayBlockingQueue<>(queueCapacity),
                        new ThreadPoolExecutor.AbortPolicy());
    }

    CheckRunService(
            JdbcTemplate db,
            TokenCipher cipher,
            CheckResultStore store,
            ObjectMapper json,
            String cidrs,
            String hosts,
            int threads,
            int queueCapacity,
            long pollInterval,
            int maxPolls) {
        this(
                db,
                cipher,
                store,
                json,
                cidrs,
                hosts,
                threads,
                queueCapacity,
                pollInterval,
                maxPolls,
                "");
    }

    CheckRunService(
            JdbcTemplate db,
            TokenCipher cipher,
            CheckResultStore store,
            ObjectMapper json,
            String cidrs,
            int threads,
            int queueCapacity,
            long pollInterval,
            int maxPolls) {
        this(db, cipher, store, json, cidrs, "", threads, queueCapacity, pollInterval, maxPolls);
    }

    // 중복 점검 차단 후 실행 대기열 등록
    public Submission submit(String projectId, String instanceId, String checkId) {
        return submit(projectId, instanceId, checkId, false, null);
    }

    public Submission submitAutomatic(String projectId, String instanceId, String checkId) {
        return submit(projectId, instanceId, checkId, true, null);
    }

    // 중복 점검 차단 후 실행 대기열 등록
    Submission submit(
            String projectId, String instanceId, String checkId, boolean automatic, Consumer<ObjectNode> onComplete) {
        String key = projectId + "/" + instanceId + "/" + checkId;
        if (!running.add(key)) {
            return Submission.ALREADY_RUNNING;
        }
        try {
            executor.execute(
                    () -> {
                        ObjectNode response = null;
                        try {
                            response = execute(projectId, instanceId, checkId, automatic);
                        } finally {
                            running.remove(key);
                            if (onComplete != null) onComplete.accept(response);
                        }
                    });
            return Submission.ACCEPTED;
        } catch (RejectedExecutionException error) {
            running.remove(key);
            return Submission.QUEUE_FULL;
        }
    }

    // 대기열에 머무는 사이 사용자가 점검을 중지했을 수 있어 실행 직전에 다시 확인한다.
    ObjectNode execute(String projectId, String instanceId, String checkId, boolean automatic) {
        final Map<String, Object> instance;
        try {
            instance =
                    db.queryForMap(
                            """
                select i.agent_base_url,i.token_ciphertext,i.token_iv,
                  case when d.api_request->>'method' <> 'SDK' then d.api_request end api_request from instances i
                join projects p using(project_id)
                join check_definitions d using(project_id,instance_id)
                where i.project_id=? and i.instance_id=? and d.check_id=?
                  and i.enabled and p.enabled and d.enabled
                  and i.transport_mode = 'WSS'
                  and d.monitoring_enabled
                """
                                    + (automatic
                                            ? " and d.automatic_enabled and (d.category <> 'API' or i.api_checks_enabled)"
                                            : ""),
                            projectId,
                            instanceId,
                            checkId);
        } catch (EmptyResultDataAccessException deleted) {
            return null;
        }
        try {
            if (instance.get("api_request") != null) {
                var definition = json.readValue(instance.get("api_request").toString(), ApiRequestDefinition.class);
                var preview = automatic ? null : json.createObjectNode();
                var result = managed.execute(projectId, instanceId, definition, false, preview);
                if (Boolean.TRUE.equals(db.queryForObject("""
                        select exists(select 1 from check_definitions where project_id=? and instance_id=?
                            and check_id=? and enabled and api_revision=?)
                        """, Boolean.class, projectId, instanceId, checkId, definition.revision()))) {
                    storeSafely(() -> store.save(projectId, instanceId, checkId, result));
                    return preview;
                }
                return null;
            }
            String token =
                    cipher.decrypt(
                            (byte[]) instance.get("token_ciphertext"),
                            (byte[]) instance.get("token_iv"));
            polling.run(
                    (String) instance.get("agent_base_url"),
                    token,
                    checkId,
                    result -> storeSafely(() -> store.save(projectId, instanceId, checkId, result)),
                    () -> storeSafely(() -> store.timeout(projectId, instanceId, checkId)));
        } catch (Exception error) {
            if (scopeExists(projectId, instanceId, checkId)) {
                storeSafely(() -> store.failed(projectId, instanceId, checkId));
            }
        }
        return null;
    }

    private boolean scopeExists(String projectId, String instanceId, String checkId) {
        try {
            Boolean exists =
                    db.queryForObject(
                            """
                select exists(
                  select 1 from instances i join check_definitions d using(project_id,instance_id)
                  where i.project_id=? and i.instance_id=? and d.check_id=?
                )
                """,
                            Boolean.class,
                            projectId,
                            instanceId,
                            checkId);
            return Boolean.TRUE.equals(exists);
        } catch (Exception deletedOrUnavailable) {
            return false;
        }
    }

    // 삭제와 저장이 겹치면 외래 키 위반 여부를 확인하여 처리
    private void storeSafely(Runnable write) {
        try {
            write.run();
        } catch (DataIntegrityViolationException deletionRace) {
            if (!isForeignKeyViolation(deletionRace)) {
                throw deletionRace;
            }
            // 저장보다 영구 삭제가 먼저 완료된 경우 외래 키로 차단하고 재시도하지 않음
        }
    }

    private boolean isForeignKeyViolation(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof SQLException sql && "23503".equals(sql.getSQLState())) {
                return true;
            }
        }
        return false;
    }

    @Override
    public void destroy() {
        executor.shutdownNow();
        try {
            executor.awaitTermination(5L, TimeUnit.SECONDS);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
    }
}
