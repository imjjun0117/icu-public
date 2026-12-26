package com.monitoring.collector;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.ToNumberPolicy;
import com.monitoring.wire.CollectorWire;
import com.neovisionaries.ws.client.WebSocket;
import com.neovisionaries.ws.client.WebSocketAdapter;
import com.neovisionaries.ws.client.WebSocketFactory;
import com.neovisionaries.ws.client.WebSocketFrame;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

// 시작 API 요청당 연결 1회만 시도하고 단절 시 수집·전송 중단
public final class CollectorConnection {
    public static final String CONTEXT_KEY = CollectorConnection.class.getName();
    private static final java.lang.reflect.Type FIELDS =
            new com.google.gson.reflect.TypeToken<Map<String, Object>>() {}.getType();
    private static final int XLOG_BATCH_SIZE = CollectorWire.MAX_BATCH;
    private static final int MAX_BATCHES_PER_TICK = 8;
    private static final int PUBLISH_TICK_MS = 100;
    private static final Pattern IP_LITERAL =
            Pattern.compile("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}|[a-fA-F0-9.]*:[a-fA-F0-9:.]*");
    private final MonitorRuntime runtime;
    private final LogReader logs;
    private final String url;
    private final boolean ipBlocking;
    private volatile Set<String> blockedIps = Collections.emptySet();
    private final Gson json = new GsonBuilder().serializeNulls()
            .setObjectToNumberStrategy(ToNumberPolicy.LONG_OR_DOUBLE).create();
    private final ArrayBlockingQueue<byte[]> xlogs = new ArrayBlockingQueue<byte[]>(2000);
    private Map<String, Object> previousInfo;
    private final Map<String, Object> replies =
            Collections.synchronizedMap(
                    new LinkedHashMap<String, Object>() {
                        protected boolean removeEldestEntry(Map.Entry<String, Object> entry) {
                            return size() > 128;
                        }
                    });
    private long dropped;
    private long nextXlog;
    private volatile String state = "IDLE";
    private volatile boolean xlogEnabled;
    private volatile List<String[]> xlogExclusions = Collections.emptyList();
    private volatile boolean xlogKeepErrors;
    private volatile WebSocket socket;
    private volatile ScheduledExecutorService timer;
    private volatile ThreadPoolExecutor commands;
    private volatile ThreadPoolExecutor apiCalls;
    private final CollectorConfiguration localConfig;
    private boolean destroyed;
    private long connectedAt;
    private volatile long lastReceived;
    private volatile long lastWritten;
    private volatile int intervalSeconds = 60;
    private volatile long xlogGeneration;
    private volatile long nextSnapshot;
    private long nextPing;

    public CollectorConnection(MonitorRuntime runtime, LogReader logs, String url) {
        this(runtime, logs, url, false);
    }

    public CollectorConnection(MonitorRuntime runtime, LogReader logs, String url, boolean ipBlocking) {
        this(runtime, logs, url, ipBlocking, null);
    }

    public CollectorConnection(MonitorRuntime runtime, LogReader logs, String url, boolean ipBlocking,
            CollectorConfiguration localConfig) {
        this.localConfig = localConfig;
        this.runtime = runtime;
        this.logs = logs;
        this.url = url;
        this.ipBlocking = ipBlocking;
    }

    public synchronized Map<String, Object> start(final String ticket) {
        if (destroyed || url.length() == 0) {
            throw new IllegalStateException("TRANSPORT_NOT_CONFIGURED");
        }
        if ("CONNECTING".equals(state) || "CONNECTED".equals(state)) {
            return status();
        }
        if (ticket == null || !ticket.matches("[a-f0-9]{64}")) {
            throw new IllegalArgumentException("INVALID_CONNECTION_TICKET");
        }
        replies.clear();
        state = "CONNECTING";
        xlogEnabled = false;
        clearXlogs();
        timer = Executors.newScheduledThreadPool(2, threads());
        apiCalls = new ThreadPoolExecutor(0, 4, 30L, TimeUnit.SECONDS,
                new java.util.concurrent.SynchronousQueue<Runnable>(), threads(),
                new ThreadPoolExecutor.AbortPolicy());
        commands =
                new ThreadPoolExecutor(
                        1,
                        1,
                        0L,
                        TimeUnit.MILLISECONDS,
                        new ArrayBlockingQueue<Runnable>(16),
                        threads(),
                        new ThreadPoolExecutor.AbortPolicy());
        final ScheduledExecutorService attemptTimer = timer;
        attemptTimer.schedule(
                new Runnable() {
                    public void run() {
                        synchronized (CollectorConnection.this) {
                            if (timer == attemptTimer) {
                                terminate("FAILED");
                            }
                        }
                    }
                },
                10,
                TimeUnit.SECONDS);
        commands.execute(
                new Runnable() {
                    public void run() {
                        connect(ticket, attemptTimer);
                    }
                });
        return status();
    }

    private void connect(String ticket, final ScheduledExecutorService attemptTimer) {
        try {
            WebSocketFactory factory =
                    new WebSocketFactory().setConnectionTimeout(3000).setSocketTimeout(5000);
            if (url.startsWith("wss://")) {
                // Java 7에서도 TLS 1.2를 사용하고 기본 인증서 신뢰 검증 유지
                javax.net.ssl.SSLContext tls = javax.net.ssl.SSLContext.getInstance("TLSv1.2");
                tls.init(null, null, null);
                factory.setSSLContext(tls);
            }
            final WebSocket candidate =
                    factory.createSocket(url)
                            .setFrameQueueSize(MAX_BATCHES_PER_TICK)
                            .setMaxPayloadSize(192 * 1024)
                            .addHeader("X-Monitor-Token", runtime.authenticationToken())
                            .addHeader("X-Monitor-Ticket", ticket);
            synchronized (this) {
                if (timer != attemptTimer || !"CONNECTING".equals(state)) {
                    if (candidate.getSocket() != null) {
                        candidate.getSocket().close();
                    }
                    return;
                }
                socket = candidate;
            }
            candidate.addListener(
                    new WebSocketAdapter() {
                        public void onConnected(WebSocket ws, Map<String, List<String>> headers) {
                            synchronized (CollectorConnection.this) {
                                if (socket == ws && timer == attemptTimer) {
                                    state = "CONNECTED";
                                    connectedAt = System.currentTimeMillis();
                                    lastReceived = connectedAt;
                                    lastWritten = connectedAt;
                                }
                            }
                        }

                        public void onTextMessage(WebSocket ws, String text) {
                            if (socket == ws) terminate("CLOSED");
                        }

                        public void onBinaryMessage(final WebSocket ws, final byte[] bytes) {
                            if (socket != ws) {
                                return;
                            }
                            lastReceived = System.currentTimeMillis();
                            if (bytes.length > 192 * 1024) {
                                terminate("CLOSED");
                                return;
                            }
                            try {
                                commands.execute(
                                        new Runnable() {
                                            public void run() {
                                                if (socket == ws) {
                                                    command(bytes, ws);
                                                }
                                            }
                                        });
                            } catch (RuntimeException full) {
                                terminate("CLOSED");
                            }
                        }

                        public void onPongFrame(WebSocket ws, WebSocketFrame frame) {
                            lastReceived = System.currentTimeMillis();
                        }

                        public void onDisconnected(
                                WebSocket ws,
                                WebSocketFrame server,
                                WebSocketFrame client,
                                boolean byServer) {
                            if (socket == ws) {
                                terminate("CLOSED");
                            }
                        }

                        public void onFrameSent(WebSocket ws, WebSocketFrame frame) {
                            lastWritten = System.currentTimeMillis();
                        }
                    });
            candidate.connect();
            synchronized (this) {
                if (timer != attemptTimer
                        || !("CONNECTED".equals(state) || "CONNECTING".equals(state))) {
                    candidate.getSocket().close();
                    return;
                }
                candidate.getSocket().setSoTimeout(65000);
                connectedAt = System.currentTimeMillis();
                lastReceived = connectedAt;
                lastWritten = connectedAt;
                state = "CONNECTED";
                previousInfo = null;
                nextSnapshot = 0;
                nextPing = 0;
            }
            // 첫 10초 제한은 연결된 상태에서는 종료하지 않도록 별도 작업으로 대체
            attemptTimer.scheduleAtFixedRate(
                    new Runnable() {
                        public void run() {
                            if (timer == attemptTimer && "CONNECTED".equals(state)) {
                                if (System.currentTimeMillis() - lastReceived > 65000
                                        || System.currentTimeMillis() - lastWritten > 65000) {
                                    terminate("CLOSED");
                                }
                            }
                        }
                    },
                    30,
                    10,
                    TimeUnit.SECONDS);
            attemptTimer.scheduleWithFixedDelay(
                    new Runnable() {
                        public void run() {
                            if (timer == attemptTimer) {
                                publish(candidate);
                            }
                        }
                    },
                    0,
                    PUBLISH_TICK_MS,
                    TimeUnit.MILLISECONDS);
        } catch (Exception failed) {
            if (timer == attemptTimer) {
                terminate("CONNECTING".equals(state) ? "FAILED" : "CLOSED");
            }
        }
    }

    private void command(byte[] bytes, WebSocket expected) {
        String id = "";
        try {
            JsonObject request = json.toJsonTree(CollectorWire.decode(bytes)).getAsJsonObject();
            id = request.get("id").getAsString();
            if (!id.matches("[a-f0-9-]{36}")) {
                throw new IllegalArgumentException("INVALID_COMMAND_ID");
            }
            if (replies.containsKey(id)) {
                reply(id, replies.get(id), expected);
                return;
            }
            String endpoint = request.get("endpoint").getAsString();
            JsonObject body =
                    request.has("body") && request.get("body").isJsonObject()
                            ? request.getAsJsonObject("body")
                            : new JsonObject();
            Object result;
            if ("configure".equals(endpoint)) {
                synchronized (this) {
                    if (socket != expected) {
                        return;
                    }
                    List<String[]> exclusions = new ArrayList<String[]>();
                    if (body.has("xlog_exclusions")) {
                        for (JsonElement item : body.getAsJsonArray("xlog_exclusions")) {
                            String pattern = item.getAsString();
                            if (exclusions.size() >= 100 || pattern.isEmpty() || pattern.length() > 512) {
                                throw new IllegalArgumentException("INVALID_XLOG_PATTERN");
                            }
                            exclusions.add(pattern.split("\\*", -1));
                        }
                    }
                    xlogExclusions = exclusions;
                    xlogKeepErrors = body.has("xlog_keep_errors") && body.get("xlog_keep_errors").getAsBoolean();
                    xlogEnabled = body.get("xlog_enabled").getAsBoolean();
                    xlogGeneration++;
                    intervalSeconds =
                            Math.max(
                                    5,
                                    Math.min(715827882, body.get("interval_seconds").getAsInt()));
                    // 연결 직후 기본 주기로 예약된 수집도 새 주기 안에 실행한다.
                    nextSnapshot = Math.min(nextSnapshot, System.currentTimeMillis() + intervalSeconds * 1000L);
                    int dbInterval = body.has("db_interval") ? body.get("db_interval").getAsInt() : 0;
                    int dbTimeout = body.has("db_timeout") ? body.get("db_timeout").getAsInt() : 3;
                    runtime.configureDb(dbInterval <= 0 ? 0 : Math.max(60, Math.min(86400, dbInterval)),
                            Math.max(1, Math.min(30, dbTimeout)));
                    if (!xlogEnabled) {
                        clearXlogs();
                    }
                }
                result = status();
            } else if ("ip-blocks".equals(endpoint) && ipBlocking) {
                synchronized (this) {
                    if (socket != expected) {
                        return;
                    }
                    if (body.getAsJsonArray("ips").size() > 100) {
                        throw new IllegalArgumentException("TOO_MANY_IPS");
                    }
                    Set<String> next = new HashSet<String>();
                    for (JsonElement item : body.getAsJsonArray("ips")) {
                        if (!item.isJsonPrimitive() || !item.getAsJsonPrimitive().isString()) {
                            throw new IllegalArgumentException("INVALID_IP");
                        }
                        String address = normalizeIp(item.getAsString());
                        if (address == null) {
                            throw new IllegalArgumentException("INVALID_IP");
                        }
                        next.add(address);
                    }
                    blockedIps = next;
                }
                result = Collections.singletonMap("applied", Boolean.TRUE);
            } else if ("info".equals(endpoint)) {
                result = runtime.info();
            } else if ("snapshot".equals(endpoint)) {
                result = runtime.snapshot();
            } else if ("api/request".equals(endpoint)) {
                final String requestId = id;
                final JsonObject spec = body;
                final WebSocket connection = expected;
                try {
                    apiCalls.execute(new Runnable() {
                        public void run() {
                            if (socket != connection) return;
                            reply(requestId, spec.has("local_type") ? LocalCheck.run(spec, localConfig)
                                    : ManagedHttpRequest.run(spec), connection);
                        }
                    });
                } catch (java.util.concurrent.RejectedExecutionException busy) {
                    reply(id, Collections.singletonMap("code", "COLLECTOR_BUSY"), expected);
                }
                return;
            } else if ("checks/run".equals(endpoint)) {
                List<String> ids = new ArrayList<String>();
                for (com.google.gson.JsonElement item : body.getAsJsonArray("check_ids")) {
                    ids.add(item.getAsString());
                }
                if (ids.isEmpty() || ids.size() > 20) {
                    throw new IllegalArgumentException("INVALID_REQUEST");
                }
                result = runtime.startChecks(ids);
            } else if ("checks/results".equals(endpoint)) {
                result = runtime.results(body.get("job_id").getAsString(), null);
            } else if ("logs/read".equals(endpoint)) {
                String path = body.get("path").getAsString();
                String encoding = body.get("encoding").getAsString();
                Map<String, Object> log =
                        body.has("incident") && body.get("incident").getAsBoolean()
                                ? logs.incidentTail(path, encoding)
                                : logs.read(path, encoding,
                                        body.has("cursor") && !body.get("cursor").isJsonNull()
                                                ? body.get("cursor").getAsString()
                                                : null);
                log.put("identity", runtime.info().get("identity"));
                result = log;
            } else {
                throw new IllegalArgumentException("UNKNOWN_COMMAND");
            }
            replies.put(id, result);
            reply(id, result, expected);
        } catch (Exception invalid) {
            String code = "COMMAND_FAILED";
            if (invalid instanceof java.io.IOException) {
                String message = invalid.getMessage();
                code =
                        message != null && message.matches("[A-Z_]{3,40}")
                                ? message
                                : "LOG_FILE_UNAVAILABLE";
            }
            reply(id, Collections.singletonMap("code", code), expected);
        }
    }

    private void publish(WebSocket expected) {
        if (socket != expected || !"CONNECTED".equals(state)) {
            return;
        }
        try {
            long now = System.currentTimeMillis();
            if (now >= nextSnapshot) {
                nextSnapshot = now + intervalSeconds * 1000L;
                Map<String, Object> snapshot = new LinkedHashMap<String, Object>();
                snapshot.put("type", "snapshot");
                Map<String, Object> info = runtime.info();
                Object observedAt = info.remove("observed_at");
                synchronized (this) {
                    if (socket != expected) return;
                    if (!info.equals(previousInfo)) {
                        previousInfo = new LinkedHashMap<String, Object>(info);
                        info.put("observed_at", observedAt);
                        snapshot.put("info", info);
                    }
                }
                Map<String, Object> metrics = runtime.snapshot();
                metrics.remove("identity");
                snapshot.put("snapshot", metrics);
                send(snapshot, expected);
            }
            if (xlogEnabled) {
                publishXlogs(expected);
            }
            if (now >= nextPing) {
                nextPing = now + 30000L;
                send(Collections.singletonMap("type", "heartbeat"), expected);
                expected.sendPing();
            }
        } catch (RuntimeException failure) {
            synchronized (this) {
                if (socket == expected) {
                    terminate("CLOSED");
                }
            }
        }
    }

    // 한산할 때는 1초간 모으고, 밀린 묶음은 소켓 전송 큐 크기만큼 연속 처리한다.
    private void publishXlogs(WebSocket expected) {
        for (int i = 0; i < MAX_BATCHES_PER_TICK; i++) {
            List<byte[]> batch;
            long excluded;
            synchronized (this) {
                if (socket != expected || !isXlogEnabled() || xlogs.isEmpty()) return;
                long now = System.currentTimeMillis();
                if (xlogs.size() < XLOG_BATCH_SIZE && now < nextXlog) return;
                batch = new ArrayList<byte[]>(XLOG_BATCH_SIZE);
                xlogs.drainTo(batch, XLOG_BATCH_SIZE);
                nextXlog = xlogs.isEmpty() ? now + 1000L : 0;
                excluded = dropped;
                dropped = 0;
            }
            // 느린 소켓이 업무 요청의 record()를 막지 않도록 잠금 밖에서 보낸다.
            expected.sendBinary(CollectorWire.batch(batch, excluded));
        }
    }

    private void clearXlogs() {
        xlogs.clear();
        dropped = 0;
        nextXlog = 0;
    }

    private void reply(String id, Object body, WebSocket expected) {
        Map<String, Object> response = new LinkedHashMap<String, Object>();
        response.put("type", "result");
        response.put("id", id);
        response.put("body", body);
        send(response, expected);
    }

    private void send(Map<String, ?> body, WebSocket expected) {
        if (socket == expected && expected != null && "CONNECTED".equals(state)) {
            // 기존 점검 DTO의 필드명과 null 값을 유지하고 문자열 변환은 생략한다.
            Map<String, Object> fields = json.fromJson(json.toJsonTree(body), FIELDS);
            expected.sendBinary(CollectorWire.encode(fields));
        }
    }

    public boolean isIpBlocked(String address) {
        Set<String> current = blockedIps;
        return !current.isEmpty() && current.contains(normalizeIp(address));
    }

    private static String normalizeIp(String address) {
        if (address == null || address.length() > 64) {
            return null;
        }
        int scope = address.indexOf('%');
        if (scope >= 0 && address.indexOf(':') >= 0) {
            address = address.substring(0, scope);
        }
        if (!IP_LITERAL.matcher(address).matches()) {
            return null;
        }
        try {
            if (address.indexOf(':') < 0) {
                String[] octets = address.split("\\.");
                byte[] bytes = new byte[4];
                for (int i = 0; i < bytes.length; i++) {
                    int value = Integer.parseInt(octets[i]);
                    if (value > 255) {
                        throw new UnknownHostException();
                    }
                    bytes[i] = (byte) value;
                }
                return InetAddress.getByAddress(bytes).getHostAddress();
            }
            return InetAddress.getByName(address).getHostAddress();
        } catch (UnknownHostException invalid) {
            return null;
        }
    }

    public boolean isXlogEnabled() {
        return xlogEnabled && "CONNECTED".equals(state);
    }

    public boolean excludeXlog(String path, int status) {
        if (xlogKeepErrors && status >= 400 && status < 600) {
            return false;
        }
        for (String[] parts : xlogExclusions) {
            if (matchesPath(path, parts)) {
                return true;
            }
        }
        return false;
    }

    // *만 와일드카드로 취급하며 요청마다 정규식을 만들거나 경로를 분해하지 않는다.
    static boolean matchesPath(String path, String[] parts) {
        if (parts.length == 1) {
            return path.equals(parts[0]);
        }
        String suffix = parts[parts.length - 1];
        if (!path.startsWith(parts[0]) || !path.endsWith(suffix)) {
            return false;
        }
        int offset = parts[0].length();
        for (int i = 1; i < parts.length - 1; i++) {
            int found = path.indexOf(parts[i], offset);
            if (found < 0) {
                return false;
            }
            offset = found + parts[i].length();
        }
        return offset <= path.length() - suffix.length();
    }

    public long xlogGeneration() {
        return xlogGeneration;
    }

    // 업무 요청에서는 전송을 기다리지 않고 상한 초과 기록 폐기
    public synchronized void record(long generation, byte[] record) {
        if (generation == xlogGeneration && isXlogEnabled() && !xlogs.offer(record)) {
            dropped++;
        }
    }

    public synchronized Map<String, Object> status() {
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("state", state);
        if (ipBlocking) {
            result.put("ip_blocking", Boolean.TRUE);
        }
        result.put("xlog_enabled", Boolean.valueOf(isXlogEnabled()));
        result.put("xlog_filtering", Boolean.TRUE);
        result.put("managed_api", Boolean.TRUE);
        result.put("queue_size", Integer.valueOf(xlogs.size()));
        result.put("connected_at", Long.valueOf(connectedAt));
        return result;
    }

    public synchronized void stop() {
        terminate("CLOSED");
    }

    public synchronized void destroy() {
        destroyed = true;
        terminate("CLOSED");
    }

    private synchronized void terminate(String finalState) {
        if ("FAILED".equals(finalState) && !"CONNECTING".equals(state)) {
            return;
        }
        state = finalState;
        xlogEnabled = false;
        xlogGeneration++;
        clearXlogs();
        WebSocket previous = socket;
        socket = null;
        if (previous != null) {
            try {
                if (previous.getSocket() != null) {
                    previous.getSocket().close();
                }
            } catch (java.io.IOException ignored) {
                // 연결 종료 실패 시에도 재접속 없이 실행 자원 정리
            }
        }
        if (timer != null) {
            timer.shutdownNow();
            timer = null;
        }
        if (apiCalls != null) apiCalls.shutdownNow();
        if (commands != null) {
            commands.shutdownNow();
        }
    }

    private static ThreadFactory threads() {
        return new ThreadFactory() {
            public Thread newThread(Runnable task) {
                Thread thread = new Thread(task, "monitor-collector-wss");
                thread.setDaemon(true);
                return thread;
            }
        };
    }
}
