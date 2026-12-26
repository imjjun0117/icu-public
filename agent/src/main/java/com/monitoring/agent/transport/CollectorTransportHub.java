package com.monitoring.agent.transport;

import com.monitoring.wire.CollectorWire;
import com.monitoring.agent.collection.CollectorClient;
import com.monitoring.agent.collection.CollectorPayloadValidator;
import com.monitoring.agent.collection.SnapshotPersistence;
import com.monitoring.agent.collection.SsrfGuard;
import com.monitoring.agent.security.TokenCipher;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.BinaryWebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

// 일회용 시작 승인으로 Collector 연결 인증 및 제한된 수신·명령 처리
@Component
public final class CollectorTransportHub extends BinaryWebSocketHandler
        implements HandshakeInterceptor, DisposableBean {
    private static final Logger log = LoggerFactory.getLogger(CollectorTransportHub.class);
    private final JdbcTemplate db;
    private final TransactionTemplate transaction;
    private final TokenCipher cipher;
    private final ObjectMapper json;
    private final SnapshotPersistence snapshots;
    private final CollectorPayloadValidator validator = new CollectorPayloadValidator();
    private final CollectorClient http;
    private final Map<String, Permit> permits = new ConcurrentHashMap<>();
    private final Map<String, Connection> connections = new ConcurrentHashMap<>();
    private final Map<String, String> states = new ConcurrentHashMap<>();
    private final Map<String, String> reasons = new ConcurrentHashMap<>();
    private final ThreadPoolExecutor writes =
            new ThreadPoolExecutor(
                    2,
                    2,
                    0L,
                    TimeUnit.MILLISECONDS,
                    new ArrayBlockingQueue<>(100),
                    new ThreadPoolExecutor.AbortPolicy());

    public CollectorTransportHub(
            JdbcTemplate db,
            TokenCipher cipher,
            ObjectMapper json,
            SnapshotPersistence snapshots,
            TransactionTemplate transaction,
            @Value("${hermes.agent-allowed-cidrs:}") String cidrs,
            @Value("${hermes.agent-allowed-hosts:}") String hosts,
            @Value("${hermes.agent-allowlist-file:}") String allowlist) {
        this.db = db;
        this.cipher = cipher;
        this.json = json;
        this.snapshots = snapshots;
        this.transaction = transaction;
        http = new CollectorClient(new SsrfGuard(cidrs, hosts, allowlist));
    }

    public synchronized Map<String, Object> startManually(String project, String instance)
            throws Exception {
        Map<String, Object> config = config(project, instance);
        if (!"WSS".equals(config.get("transport_mode"))) {
            setConnectionMode(project, instance, "WSS");
        }
        requestStart(project, instance, config);
        return status(project, instance);
    }

    public synchronized Map<String, Object> stopManually(String project, String instance) {
        if ("WSS".equals(config(project, instance).get("transport_mode"))) {
            setConnectionMode(project, instance, "NONE");
        }
        stop(project, instance);
        return status(project, instance);
    }

    private void setConnectionMode(String project, String instance, String mode) {
        db.update(
                """
                update instances set transport_mode = ?, updated_at = now()
                where project_id = ? and instance_id = ?
                """,
                mode,
                project,
                instance);
    }

    private void requestStart(String project, String instance, Map<String, Object> config)
            throws Exception {
        String key = key(project, instance);
        Connection current = connections.get(key);
        if (current != null && current.session.isOpen()) {
            return;
        }
        if (permits.values().stream()
                .anyMatch(p -> p.key.equals(key) && p.expires > System.currentTimeMillis())) {
            return;
        }
        if (connections.size() + permits.size() >= 64) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "CONNECTION_LIMIT");
        }
        String token =
                cipher.decrypt(
                        (byte[]) config.get("token_ciphertext"), (byte[]) config.get("token_iv"));
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        String ticket = HexFormat.of().formatHex(bytes);
        permits.put(ticket, new Permit(key, token, System.currentTimeMillis() + 30000));
        states.put(key, "CONNECTING");
        reasons.remove(key);
        try {
            http.startConnection(
                    config.get("agent_base_url").toString(),
                    token,
                    json.writeValueAsString(Map.of("ticket", ticket)));
        } catch (Exception failed) {
            permits.remove(ticket);
            states.put(key, "FAILED");
            reasons.put(key, com.monitoring.agent.collection.ConnectionErrorCode.classify(failed));
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE, "COLLECTOR_START_FAILED");
        }
    }

    // 기동 작업보다 먼저 실행한 수동 시작·종료를 보존하고 인스턴스별 한 번만 요청
    public synchronized boolean startOnStartup(String project, String instance) throws Exception {
        String key = key(project, instance);
        if (states.containsKey(key) || connections.containsKey(key)) {
            return false;
        }
        try {
            return startWebsocket(project, instance);
        } catch (Exception failed) {
            states.putIfAbsent(key, "FAILED");
            String reason =
                    failed instanceof ResponseStatusException response
                                    && response.getReason() != null
                            ? response.getReason()
                            : "COLLECTOR_START_FAILED";
            reasons.putIfAbsent(key, reason);
            throw failed;
        }
    }

    // 수동 종료와 진행 중 연결은 보존하고 장애 대상에 새 일회용 승인 발급
    public synchronized boolean reconnect(String project, String instance) throws Exception {
        String key = key(project, instance);
        Connection current = connections.get(key);
        if ("MANUAL_STOP".equals(reasons.get(key))
                || (current != null && current.session.isOpen())
                || permits.values().stream()
                        .anyMatch(
                                p -> p.key.equals(key) && p.expires > System.currentTimeMillis())) {
            return false;
        }
        return startWebsocket(project, instance);
    }

    private boolean startWebsocket(String project, String instance) throws Exception {
        Map<String, Object> config = config(project, instance);
        if (!"WSS".equals(config.get("transport_mode"))) {
            return false;
        }
        requestStart(project, instance, config);
        return true;
    }

    public synchronized void stop(String project, String instance) {
        String key = key(project, instance);
        permits.entrySet().removeIf(entry -> entry.getValue().key.equals(key));
        Connection current = connections.remove(key);
        states.put(key, "CLOSED");
        reasons.put(key, "MANUAL_STOP");
        if (current != null) {
            close(current, CloseStatus.NORMAL);
        }
    }

    public Map<String, Object> status(String project, String instance) {
        Map<String, Object> config = config(project, instance);
        String key = key(project, instance);
        Connection connection = connections.get(key);
        boolean pending =
                permits.values().stream()
                        .anyMatch(p -> p.key.equals(key) && p.expires > System.currentTimeMillis());
        return Map.of(
                "connection_enabled",
                "WSS".equals(config.get("transport_mode")),
                "state",
                connection != null && connection.session.isOpen()
                        ? "CONNECTED"
                        : pending ? "CONNECTING" : states.getOrDefault(key, "IDLE"),
                "xlog_enabled",
                config.get("xlog_enabled"),
                "dropped",
                connection == null ? 0L : connection.dropped.get(),
                "last_received_at",
                connection == null ? "" : Instant.ofEpochMilli(connection.lastReceived).toString(),
                "reason",
                reasons.getOrDefault(key, ""));
    }

    public boolean isConnected(String project, String instance) {
        Connection connection = connections.get(key(project, instance));
        return connection != null && connection.session.isOpen();
    }

    public boolean usesWebsocket(String base) {
        return Boolean.TRUE.equals(
                db.queryForObject(
                        """
                select exists(
                    select 1
                    from instances
                    where agent_base_url = ?
                        and transport_mode = 'WSS'
                )
                """,
                        Boolean.class,
                        base));
    }

    public byte[] request(String base, String endpoint, String query, byte[] body)
            throws Exception {
        var instances =
                db.queryForList(
                        """
                select
                    project_id
                    ,instance_id
                from instances
                where agent_base_url = ?
                    and transport_mode = 'WSS'
                    and enabled
                """,
                        base);
        if (instances.size() != 1) {
            throw new IllegalStateException("TRANSPORT_INSTANCE_AMBIGUOUS");
        }
        var instance = instances.getFirst();
        JsonNode payload = body == null ? json.readTree("{}") : json.readTree(body);
        if (query != null && endpoint.equals("checks/results")) {
            payload =
                    json.valueToTree(
                            Map.of(
                                    "job_id",
                                    java.net.URLDecoder.decode(
                                            query.substring(query.indexOf('=') + 1),
                                            StandardCharsets.UTF_8)));
        }
        String key =
                key(instance.get("project_id").toString(), instance.get("instance_id").toString());
        JsonNode result = rpc(key, endpoint, payload);
        if ("logs/read".equals(endpoint)
                && result.has("text")
                && !result.path("text").asString().isEmpty()) {
            JsonNode saved = result;
            writes.execute(() -> store(key, "LOG", saved));
        }
        return json.writeValueAsBytes(result);
    }

    public JsonNode runApi(String project, String instance, JsonNode request) throws Exception {
        Connection current = connections.get(key(project, instance));
        if (current == null || !current.session.isOpen()) {
            throw new IllegalStateException("COLLECTOR_DISCONNECTED");
        }
        if (!current.managedApi) {
            throw new IllegalStateException("COLLECTOR_UPDATE_REQUIRED");
        }
        return rpc(current, "api/request", request);
    }

    public String xlogSupport(String project, String instance) {
        Connection current = connections.get(key(project, instance));
        return current == null || !current.session.isOpen() ? "UNKNOWN" : current.xlogSupport;
    }

    void refreshXlog(String project, String instance) {
        Connection current = connections.get(key(project, instance));
        if (current == null) {
            return;
        }
        try {
            configure(project, instance);
        } catch (Exception failed) {
            log.warn("XLog configuration failed: instance={}/{}", project, instance);
            close(current, CloseStatus.SERVER_ERROR);
        }
    }

    public void configure(String project, String instance) throws Exception {
        Connection current = connections.get(key(project, instance));
        if (current == null) {
            return;
        }
        synchronized (current) {
            var config = config(project, instance);
            JsonNode result = rpc(
                    current,
                    "configure",
                    json.valueToTree(
                            Map.of(
                                    "xlog_enabled", config.get("xlog_enabled"),
                                    "xlog_exclusions", json.readTree(config.getOrDefault("xlog_exclusions", "[]").toString()),
                                    "xlog_keep_errors", config.getOrDefault("xlog_keep_errors", false),
                                    "db_interval", Boolean.TRUE.equals(config.get("db_check_enabled"))
                                            ? ((Number)config.get("db_check_minutes")).intValue()*60 : 0,
                                    "db_timeout", config.getOrDefault("db_timeout_seconds", 3),
                                    "interval_seconds", config.get("poll_interval_seconds"))));
            current.ipBlocking = result.path("ip_blocking").asBoolean(false);
            current.managedApi = result.path("managed_api").asBoolean(false);
            current.xlogSupport = result.path("xlog_filtering").asBoolean(false) ? "SUPPORTED" : "LEGACY";
        }
    }

    public boolean ipBlockingAvailable(String project, String instance) {
        Connection current = connections.get(key(project, instance));
        return current != null && current.session.isOpen() && current.ipBlocking;
    }

    public boolean ipBlocksApplied(String project, String instance, long revision) {
        Connection current = connections.get(key(project, instance));
        return current != null && current.session.isOpen() && current.ipBlocking
                && current.ipBlockRevision == revision;
    }

    // HTTP 쓰기와 감사 기록이 커밋된 후에만 차단 목록을 전송
    @Scheduled(fixedDelay = 5000)
    public void syncIpBlocks() {
        connections.forEach((key, current) -> {
            if (!current.ipBlocking || !current.session.isOpen() || current.syncingIpBlocks.get()) {
                return;
            }
            String[] parts = key.split("/", 2);
            var rows = db.queryForList(
                    """
                    select i.ip_block_revision, i.blocked_ips::text as ips
                    from instances i join projects p using(project_id)
                    where i.project_id = ? and i.instance_id = ?
                        and i.enabled and p.enabled and i.transport_mode = 'WSS'
                        and i.ip_block_revision <> ?
                    """,
                    parts[0], parts[1], current.ipBlockRevision);
            if (rows.isEmpty()) {
                return;
            }
            var row = rows.getFirst();
            long revision = ((Number) row.get("ip_block_revision")).longValue();
            if (revision == current.ipBlockRevision || !current.syncingIpBlocks.compareAndSet(false, true)) {
                return;
            }
            try {
                writes.execute(() -> {
                    try {
                        if (connections.get(key) == current && rpc(current, "ip-blocks",
                                json.createObjectNode().set("ips", json.readTree(row.get("ips").toString())))
                                .path("applied").asBoolean(false)) {
                            current.ipBlockRevision = revision;
                        }
                    } catch (Exception retry) {
                        log.debug("IP block list delivery will retry: instance={}", key);
                    } finally {
                        current.syncingIpBlocks.set(false);
                    }
                });
            } catch (java.util.concurrent.RejectedExecutionException busy) {
                current.syncingIpBlocks.set(false);
            }
        });
    }

    private JsonNode rpc(String key, String endpoint, JsonNode payload) throws Exception {
        return rpc(connections.get(key), endpoint, payload);
    }

    private JsonNode rpc(Connection current, String endpoint, JsonNode payload) throws Exception {
        if (current == null || !current.session.isOpen()) {
            throw new IllegalStateException("COLLECTOR_DISCONNECTED");
        }
        String id = UUID.randomUUID().toString();
        CompletableFuture<JsonNode> answer = new CompletableFuture<>();
        synchronized (current.pending) {
            if (current.pending.size() >= 16) {
                throw new IllegalStateException("COLLECTOR_BUSY");
            }
            current.pending.put(id, answer);
        }
        try {
            current.session.sendMessage(
                    new BinaryMessage(CollectorWire.encode(Map.of(
                            "id", id, "endpoint", endpoint, "body", json.convertValue(payload, Object.class)))));
        } catch (Exception failed) {
            current.pending.remove(id);
            throw failed;
        }
        return await(current, id, answer, "api/request".equals(endpoint) ? 35 : 5);
    }

    private JsonNode await(Connection current, String id, CompletableFuture<JsonNode> answer, int seconds)
            throws Exception {
        try {
            return answer.get(seconds, TimeUnit.SECONDS);
        } finally {
            current.pending.remove(id);
        }
    }

    @Override
    public boolean beforeHandshake(
            ServerHttpRequest request,
            ServerHttpResponse response,
            WebSocketHandler handler,
            Map<String, Object> attributes) {
        String ticket = request.getHeaders().getFirst("X-Monitor-Ticket");
        String supplied = request.getHeaders().getFirst("X-Monitor-Token");
        Permit permit = ticket == null ? null : permits.remove(ticket);
        boolean valid =
                permit != null
                        && permit.expires > System.currentTimeMillis()
                        && supplied != null
                        && MessageDigest.isEqual(
                                permit.token.getBytes(StandardCharsets.UTF_8),
                                supplied.getBytes(StandardCharsets.UTF_8));
        if (!valid) {
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }
        String[] parts = permit.key.split("/", 2);
        try {
            if (!"WSS".equals(config(parts[0], parts[1]).get("transport_mode"))) {
                response.setStatusCode(HttpStatus.UNAUTHORIZED);
                return false;
            }
        } catch (ResponseStatusException unavailable) {
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }
        attributes.put("instance", permit.key);
        return true;
    }

    @Override
    public void afterHandshake(
            ServerHttpRequest request,
            ServerHttpResponse response,
            WebSocketHandler handler,
            Exception exception) {}

    @Override
    public synchronized void afterConnectionEstablished(WebSocketSession session) throws Exception {
        String key = session.getAttributes().get("instance").toString();
        String[] parts = key.split("/", 2);
        try {
            if (!"WSS".equals(config(parts[0], parts[1]).get("transport_mode"))) {
                session.close(CloseStatus.POLICY_VIOLATION);
                return;
            }
        } catch (ResponseStatusException unavailable) {
            session.close(CloseStatus.POLICY_VIOLATION);
            return;
        }
        session.setBinaryMessageSizeLimit(CollectorWire.MAX_FRAME);
        Connection current =
                new Connection(new ConcurrentWebSocketSessionDecorator(session, 5000, 1024 * 1024));
        if (connections.size() >= 64) {
            states.put(key, "FAILED");
            session.close(CloseStatus.POLICY_VIOLATION);
            return;
        }
        if (connections.putIfAbsent(key, current) != null) {
            session.close(CloseStatus.POLICY_VIOLATION);
            return;
        }
        states.put(key, "CONNECTED");
        reasons.remove(key);
        try {
            writes.execute(
                    () -> {
                        try {
                            configure(parts[0], parts[1]);
                        } catch (Exception failure) {
                            close(current, CloseStatus.SERVER_ERROR);
                        }
                    });
        } catch (RuntimeException full) {
            close(current, CloseStatus.SERVER_ERROR);
        }
    }

    @Override
    protected void handleBinaryMessage(WebSocketSession session, BinaryMessage message)
            throws Exception {
        String key = session.getAttributes().get("instance").toString();
        Connection current = connections.get(key);
        if (current == null || !current.session.getId().equals(session.getId())) {
            session.close(CloseStatus.POLICY_VIOLATION);
            return;
        }
        current.lastReceived = System.currentTimeMillis();
        JsonNode value;
        try {
            if (message.getPayloadLength() > CollectorWire.MAX_FRAME) {
                session.close(CloseStatus.TOO_BIG_TO_PROCESS);
                return;
            }
            byte[] data = new byte[message.getPayloadLength()];
            message.getPayload().get(data);
            value = json.valueToTree(CollectorWire.decode(data));
        } catch (RuntimeException invalid) {
            close(current, CloseStatus.BAD_DATA);
            return;
        }
        String type = value.path("type").asString();
        if ("heartbeat".equals(type)) {
            return;
        }
        if ("result".equals(type)) {
            CompletableFuture<JsonNode> answer =
                    current.pending.remove(value.path("id").asString());
            if (answer != null) {
                answer.complete(value.path("body"));
            }
            return;
        }
        try {
            // 수신 순서대로 연결별 정보를 확정한 뒤 저장 스레드에 넘긴다.
            if ("snapshot".equals(type)) {
                if (value.has("info")) {
                    String[] parts = key.split("/", 2);
                    validator.validateInfo(json.writeValueAsBytes(value.path("info")), parts[0], parts[1]);
                    current.info = value.path("info");
                }
                if (current.info == null || !value.path("snapshot").isObject()) {
                    close(current, CloseStatus.BAD_DATA);
                    return;
                }
                var metrics = (tools.jackson.databind.node.ObjectNode) value.path("snapshot");
                if (!metrics.has("identity")) metrics.set("identity", current.info.path("identity"));
            }
            JsonNode info = current.info;
            writes.execute(() -> persistMessage(key, current, type, value, info));
        } catch (java.util.concurrent.RejectedExecutionException full) {
            close(current, CloseStatus.SERVER_ERROR);
        } catch (RuntimeException invalid) {
            close(current, CloseStatus.BAD_DATA);
        }
    }

    private void persistMessage(String key, Connection current, String type, JsonNode value, JsonNode info) {
        try {
            String[] parts = key.split("/", 2);
            // 대기열에 들어간 뒤 수집 설정이 바뀌었을 수 있어 저장 시점에 확인한다.
            Map<String, Object> config = config(parts[0], parts[1]);
            switch (type) {
                case "snapshot" -> saveSnapshot(parts[0], parts[1], info, value.path("snapshot"));
                case "xlog" -> {
                    if (Boolean.TRUE.equals(config.get("xlog_enabled"))) {
                        current.dropped.addAndGet(Math.max(0, value.path("dropped").asLong()));
                        storeXlogs(key, value.path("items"));
                    }
                }
                default -> throw new IllegalArgumentException("UNKNOWN_MESSAGE");
            }
        } catch (Exception invalid) {
            if ("xlog".equals(type)) {
                log.warn(
                        "XLog batch failed: instance={}, failure_type={}",
                        key,
                        invalid.getClass().getSimpleName());
            }
            close(current, CloseStatus.SERVER_ERROR);
        }
    }

    private void saveSnapshot(String project, String instance, JsonNode info, JsonNode snapshot) {
        validator.validateSnapshot(json.writeValueAsBytes(snapshot), project, instance);
        snapshots.save(project, instance, info, snapshot, Instant.now());
    }

    // 묶음 전체를 검증한 뒤 같은 트랜잭션에서 저장해 부분 저장 방지
    void storeXlogs(String key, JsonNode items) {
        if (!items.isArray() || items.size() > 50) {
            throw new IllegalArgumentException("INVALID_XLOG_BATCH");
        }
        String[] parts = key.split("/", 2);
        var batch = new ArrayList<Object[]>(items.size());
        for (JsonNode item : items) {
            if (item.path("path").asString().length() > 512
                    || !item.path("path").asString().startsWith("/")
                    || !item.path("method").asString().matches("[A-Z]{1,16}")
                    || !item.path("status").isIntegralNumber()
                    || !item.path("duration_ms").isIntegralNumber()
                    || !item.path("started_at").isIntegralNumber()
                    || item.path("status").asInt() < 100
                    || item.path("status").asInt() > 599
                    || item.path("duration_ms").asLong() < 0) {
                throw new IllegalArgumentException("INVALID_XLOG");
            }
            if (item.has("client_ip")
                    && (!item.path("client_ip").isString()
                            || !item.path("client_ip")
                                    .asString()
                                    .matches("[0-9a-fA-F:.]{1,45}(?:%[0-9a-zA-Z_.-]{1,18})?"))) {
                throw new IllegalArgumentException("INVALID_XLOG_CLIENT_IP");
            }
            if (item.path("started_at").asLong() <= 0) {
                throw new IllegalArgumentException("INVALID_XLOG_TIME");
            }
            var payload =
                    new LinkedHashMap<String, Object>(
                            Map.of(
                                    "started_at", item.path("started_at").asLong(),
                                    "path", item.path("path").asString(),
                                    "method", item.path("method").asString(),
                                    "status", item.path("status").asInt(),
                                    "duration_ms", item.path("duration_ms").asLong()));
            if (item.has("client_ip")) {
                payload.put("client_ip", item.path("client_ip").asString());
            }
            batch.add(new Object[] {parts[0], parts[1], json.writeValueAsString(payload)});
        }
        if (batch.isEmpty()) {
            return;
        }
        long started = System.nanoTime();
        transaction.executeWithoutResult(
                status ->
                        db.batchUpdate(
                                """
                                insert into collector_events(
                                    project_id
                                    ,instance_id
                                    ,kind
                                    ,payload
                                )
                                values(?, ?, 'XLOG', ?::jsonb)
                                """,
                                batch));
        log.debug(
                "Stored XLog batch: instance={}, rows={}, elapsed_ms={}",
                key,
                batch.size(),
                TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started));
    }

    private void store(String key, String kind, JsonNode value) {
        String[] parts = key.split("/", 2);
        db.update(
                """
                insert into collector_events(
                    project_id
                    ,instance_id
                    ,kind
                    ,payload
                )
                values(?, ?, ?, ?::jsonb)
                """,
                parts[0],
                parts[1],
                kind,
                json.writeValueAsString(value));
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        String key = session.getAttributes().get("instance").toString();
        Connection current = connections.get(key);
        if (current != null && current.session.getId().equals(session.getId())) {
            connections.remove(key, current);
            states.put(key, "CLOSED");
            reasons.putIfAbsent(key, "CONNECTION_CLOSED");
            current.pending
                    .values()
                    .forEach(
                            f ->
                                    f.completeExceptionally(
                                            new IllegalStateException("COLLECTOR_DISCONNECTED")));
        }
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception)
            throws Exception {
        session.close(CloseStatus.SERVER_ERROR);
    }

    @Scheduled(fixedDelay = 30000)
    public void cleanup() {
        permits.entrySet()
                .removeIf(
                        entry -> {
                            if (entry.getValue().expires < System.currentTimeMillis()) {
                                if (!connections.containsKey(entry.getValue().key)) {
                                    states.put(entry.getValue().key, "FAILED");
                                    reasons.put(entry.getValue().key, "NO_CONNECTION_RECEIVED");
                                }
                                return true;
                            }
                            return false;
                        });
        var registered =
                db.queryForList(
                        """
                select i.project_id || '/' || i.instance_id
                from instances i
                join projects p using(project_id)
                where i.enabled
                    and p.enabled
                    and i.transport_mode = 'WSS'
                """,
                        String.class);
        states.keySet().retainAll(registered);
        reasons.keySet().retainAll(registered);
        connections.forEach(
                (key, current) -> {
                    if (!registered.contains(key)
                            || System.currentTimeMillis() - current.lastReceived > 75000) {
                        close(current, CloseStatus.SESSION_NOT_RELIABLE);
                    }
                });
        // 만료분이 밀린 경우에만 추가 정리한다. 한 트랜잭션의 삭제량은 그대로 유지한다.
        final int batchSize = 5000;
        for (int batch = 0; batch < 4; batch++) {
            int removed = db.update(
                    """
                    delete from collector_events where id in (
                        select id from collector_events
                        where received_at < now() - interval '1 day'
                        order by received_at, id limit ? for update skip locked
                    )
                    """, batchSize);
            if (removed < batchSize) {
                break;
            }
        }
        db.update(
                """
                delete from collector_events where id in (
                    select id from (
                        select id, kind, row_number() over (
                            partition by project_id, instance_id, kind order by id desc
                        ) as position
                        from collector_events
                        where kind = 'LOG'
                    ) ranked
                    where position > 100
                )
                """);
    }

    private Map<String, Object> config(String project, String instance) {
        var rows =
                db.queryForList(
                        """
                select
                    i.*
                from instances i
                join projects p using(project_id)
                where i.project_id = ?
                    and i.instance_id = ?
                    and i.enabled
                    and p.enabled
                """,
                        project,
                        instance);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "INSTANCE_NOT_FOUND");
        }
        return rows.getFirst();
    }

    private static String key(String project, String instance) {
        return project + "/" + instance;
    }

    private void close(Connection connection, CloseStatus status) {
        try {
            connection.session.close(status);
        } catch (Exception ignored) {
            // 종료 실패와 관계없이 대기 명령 해제
        }
        connection
                .pending
                .values()
                .forEach(
                        f ->
                                f.completeExceptionally(
                                        new IllegalStateException("COLLECTOR_DISCONNECTED")));
    }

    public void destroy() {
        connections.values().forEach(connection -> close(connection, CloseStatus.GOING_AWAY));
        permits.clear();
        writes.shutdownNow();
    }

    private record Permit(String key, String token, long expires) {}

    private static final class Connection {
        final WebSocketSession session;
        final Map<String, CompletableFuture<JsonNode>> pending = new ConcurrentHashMap<>();
        volatile long lastReceived = System.currentTimeMillis();
        final AtomicLong dropped = new AtomicLong();
        volatile JsonNode info;
        volatile boolean managedApi;
        volatile String xlogSupport = "UNKNOWN";
        volatile boolean ipBlocking;
        volatile long ipBlockRevision = -1;
        final AtomicBoolean syncingIpBlocks = new AtomicBoolean();

        Connection(WebSocketSession session) {
            this.session = session;
        }
    }
}
