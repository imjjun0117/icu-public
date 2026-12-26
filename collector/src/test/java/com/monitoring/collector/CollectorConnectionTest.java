package com.monitoring.collector;

import com.google.gson.JsonObject;
import com.google.gson.Gson;
import com.monitoring.wire.CollectorWire;
import java.nio.ByteBuffer;
import java.net.InetSocketAddress;
import java.util.Map;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.java_websocket.WebSocket;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.server.WebSocketServer;
import org.junit.Test;
import static org.junit.Assert.*;

// 실제 소켓으로 인증 헤더·명령·단절 후 재시도 금지 검증
public class CollectorConnectionTest {
    private static final String TOKEN = "01234567890123456789012345678901";
    private static final String TICKET = TOKEN + TOKEN;
    private static final int XLOG_RECORD_COUNT = 2600;
    private static final int XLOG_QUEUE_LIMIT = 2000;
    private static final int XLOG_BATCH_LIMIT = 50;
    private static final long MESSAGE_TIMEOUT_MS = 5000;
    // 100ms마다 한 묶음씩만 전송하면 2,000건에 4초 이상이 걸린다.
    private static final long XLOG_DRAIN_TIMEOUT_MS = 3000;

    @Test
    public void explicitStartConnectsOnceAndDisconnectStopsXlogWithoutRetry() throws Exception {
        Server server = new Server();
        server.start();
        assertTrue(server.ready.await(5, TimeUnit.SECONDS));
        MonitorRuntime runtime =
                new MonitorCollectorBuilder().identity("sample-a", "prod").token(TOKEN).build();
        CollectorConnection collector =
                new CollectorConnection(
                        runtime, new LogReader(""), "ws://127.0.0.1:" + server.getPort());
        try {
            assertEquals("IDLE", collector.status().get("state"));
            assertFalse(collector.status().containsKey("ip_blocking"));
            assertEquals(0, server.opens.get());
            collector.start(TICKET);
            collector.start(TICKET);
            assertTrue(server.opened.await(5, TimeUnit.SECONDS));
            assertEquals(TOKEN, server.token);
            assertEquals(TICKET, server.ticket);
            String configureId = "00000000-0000-0000-0000-000000000001";
            server.send(
                    "{\"id\":\""
                            + configureId
                            + "\",\"endpoint\":\"configure\","
                            + "\"body\":{\"xlog_enabled\":true,\"interval_seconds\":60,"
                            + "\"xlog_exclusions\":[\"*.css\",\"/site/*/images/*\",\"/check\",\"*/health\"],"
                            + "\"xlog_keep_errors\":true}}");
            JsonObject configured;
            try {
                configured = server.result(configureId);
            } catch (AssertionError failed) {
                throw new AssertionError(collector.status().toString(), failed);
            }
            assertTrue(configured.getAsJsonObject("body").get("xlog_enabled").getAsBoolean());
            assertTrue(configured.getAsJsonObject("body").get("xlog_filtering").getAsBoolean());
            assertTrue(collector.excludeXlog("/a/b/main.css", 200));
            assertTrue(collector.excludeXlog("/site/a/b/images/c/d.jpg", 302));
            assertTrue(collector.excludeXlog("/health", 200));
            assertTrue(collector.excludeXlog("/check", 200));
            assertFalse(collector.excludeXlog("/check/other", 200));
            assertFalse(collector.excludeXlog("/main.css.map", 200));
            assertFalse(collector.excludeXlog("/main.css", 404));
            assertFalse(collector.excludeXlog("/main.css", 500));
            long generation = collector.xlogGeneration();
            // 폐기 없는 첫 전송을 먼저 수신해 생산·전송 스레드의 실행 순서 차이 재현
            collector.record(
                    generation, CollectorWire.xlog(1L, 0, "GET", "/sample", null, 200));
            assertTrue(server.firstXlog.await(MESSAGE_TIMEOUT_MS, TimeUnit.MILLISECONDS));
            synchronized (collector) {
                for (int i = 1; i < XLOG_RECORD_COUNT; i++) {
                    collector.record(
                            generation, CollectorWire.xlog(1L, 0, "GET", "/sample/" + i, null, 200));
                }
            }
            assertTrue(
                    ((Number) collector.status().get("queue_size")).intValue() <= XLOG_QUEUE_LIMIT);
            long received = 0;
            long dropped = 0;
            int last = 0;
            long deliveryDeadline = System.currentTimeMillis() + XLOG_DRAIN_TIMEOUT_MS;
            while (received + dropped < XLOG_RECORD_COUNT) {
                JsonObject xlog = server.message("xlog", deliveryDeadline);
                int batchSize = xlog.getAsJsonArray("items").size();
                assertTrue(batchSize <= XLOG_BATCH_LIMIT);
                for (com.google.gson.JsonElement item : xlog.getAsJsonArray("items")) {
                    String path = item.getAsJsonObject().get("path").getAsString();
                    if (received == 0) {
                        assertEquals("/sample", path);
                    } else {
                        int index = Integer.parseInt(path.substring("/sample/".length()));
                        assertTrue(index > last);
                        last = index;
                    }
                    received++;
                }
                dropped += xlog.get("dropped").getAsLong();
            }
            assertEquals(XLOG_RECORD_COUNT, received + dropped);
            assertEquals(XLOG_QUEUE_LIMIT + 1, received);
            assertTrue(dropped > 0);
            assertEquals(0, collector.status().get("queue_size"));
            server.connection.close();
            long deadline = System.currentTimeMillis() + 5000;
            while (collector.isXlogEnabled() && System.currentTimeMillis() < deadline) {
                Thread.sleep(10);
            }
            assertFalse(collector.isXlogEnabled());
            assertEquals(0, collector.status().get("queue_size"));
            Thread.sleep(1200);
            assertEquals(1, server.opens.get());
            assertEquals("CLOSED", collector.status().get("state"));
        } finally {
            collector.destroy();
            runtime.shutdown();
            server.stop(1000);
        }
    }

    @Test
    public void metadataIsSentOncePerConnectionAndWhenChanged() throws Exception {
        Server server = new Server();
        server.start();
        MonitorRuntime runtime = new MonitorCollectorBuilder().identity("sample-a", "prod").token(TOKEN).build();
        CollectorConnection collector = new CollectorConnection(runtime, new LogReader(""),
                "ws://127.0.0.1:" + awaitPort(server));
        try {
            collector.start(TICKET);
            assertTrue(server.message("snapshot").has("info"));
            server.send("{\"id\":\"00000000-0000-0000-0000-000000000001\",\"endpoint\":\"configure\","
                    + "\"body\":{\"xlog_enabled\":false,\"interval_seconds\":5}}");
            JsonObject next = server.message("snapshot", System.currentTimeMillis() + 8000);
            assertFalse(next.has("info"));
            assertFalse(next.getAsJsonObject("snapshot").has("identity"));
            runtime.configureAttributes("changed", "/new");
            assertTrue(server.message("snapshot", System.currentTimeMillis() + 8000).has("info"));
            collector.stop();
            collector.start(TICKET);
            assertTrue(server.message("snapshot").has("info"));
        } finally {
            collector.destroy();
            runtime.shutdown();
            server.stop(1000);
        }
    }

    @Test
    public void failedConnectionDoesNotRetryAndCannotRecord() throws Exception {
        java.net.ServerSocket reservation = new java.net.ServerSocket(0);
        int port = reservation.getLocalPort();
        reservation.close();
        MonitorRuntime runtime =
                new MonitorCollectorBuilder().identity("sample-a", "prod").token(TOKEN).build();
        CollectorConnection collector =
                new CollectorConnection(runtime, new LogReader(""), "ws://127.0.0.1:" + port);
        try {
            collector.start(TICKET);
            long deadline = System.currentTimeMillis() + 5000;
            while ("CONNECTING".equals(collector.status().get("state"))
                    && System.currentTimeMillis() < deadline) {
                Thread.sleep(10);
            }
            assertEquals("FAILED", collector.status().get("state"));
            collector.record(collector.xlogGeneration(), new byte[0]);
            assertEquals(0, collector.status().get("queue_size"));
            Thread.sleep(1100);
            assertEquals("FAILED", collector.status().get("state"));
        } finally {
            collector.destroy();
            runtime.shutdown();
        }
    }

    @Test
    public void socketLogCommandsFollowAppendsAndReturnSafePathErrors() throws Exception {
        java.nio.file.Path root = java.nio.file.Files.createTempDirectory("collector-logs");
        java.nio.file.Path file = root.resolve("catalina.out");
        java.nio.file.Files.write(file, "first\n".getBytes("UTF-8"));
        Server server = new Server();
        server.start();
        assertTrue(server.ready.await(5, TimeUnit.SECONDS));
        MonitorRuntime runtime =
                new MonitorCollectorBuilder().identity("sample-a", "prod").token(TOKEN).build();
        CollectorConnection collector =
                new CollectorConnection(
                        runtime,
                        new LogReader(root.toString()),
                        "ws://127.0.0.1:" + server.getPort());
        try {
            collector.start(TICKET);
            assertTrue(server.opened.await(5, TimeUnit.SECONDS));
            JsonObject request = new JsonObject();
            request.addProperty("id", "00000000-0000-0000-0000-000000000002");
            request.addProperty("endpoint", "logs/read");
            JsonObject body = new JsonObject();
            body.addProperty("path", file.toString());
            body.addProperty("encoding", "UTF-8");
            request.add("body", body);
            server.send(request.toString());
            JsonObject first =
                    server.result(request.get("id").getAsString()).getAsJsonObject("body");
            assertEquals("first\n", first.get("text").getAsString());
            java.nio.file.Files.write(
                    file, "second\n".getBytes("UTF-8"), java.nio.file.StandardOpenOption.APPEND);
            request.addProperty("id", "00000000-0000-0000-0000-000000000003");
            body.addProperty("cursor", first.get("cursor").getAsString());
            server.send(request.toString());
            JsonObject second =
                    server.result(request.get("id").getAsString()).getAsJsonObject("body");
            assertEquals("second\n", second.get("text").getAsString());
            assertFalse(second.get("reset").getAsBoolean());
            StringBuilder lines = new StringBuilder();
            for (int i = 0; i < 520; i++) lines.append(i).append('\n');
            java.nio.file.Files.write(file, lines.toString().getBytes("UTF-8"));
            request.addProperty("id", "00000000-0000-0000-0000-000000000005");
            body.addProperty("incident", true);
            server.send(request.toString());
            JsonObject captured = server.result(request.get("id").getAsString()).getAsJsonObject("body");
            assertEquals(500, captured.get("text").getAsString().split("\n").length);
            assertTrue(captured.get("text").getAsString().startsWith("20\n"));
            request.addProperty("id", "00000000-0000-0000-0000-000000000004");
            body.addProperty("path", root.resolve("../forbidden.log").toString());
            server.send(request.toString());
            assertEquals(
                    "LOG_PATH_NOT_ALLOWED",
                    server.result(request.get("id").getAsString())
                            .getAsJsonObject("body")
                            .get("code")
                            .getAsString());
        } finally {
            collector.destroy();
            runtime.shutdown();
            server.stop(1000);
            java.nio.file.Files.deleteIfExists(file);
            java.nio.file.Files.deleteIfExists(root);
        }
    }

    @Test
    public void optedInCollectorAppliesAndReplacesExactIpBlocks() throws Exception {
        Server server = new Server();
        server.start();
        MonitorRuntime runtime =
                new MonitorCollectorBuilder().identity("sample-a", "prod").token(TOKEN).build();
        CollectorConnection collector = new CollectorConnection(runtime, new LogReader(""),
                "ws://127.0.0.1:" + awaitPort(server), true);
        try {
            assertEquals(Boolean.TRUE, collector.status().get("ip_blocking"));
            collector.start(TICKET);
            assertTrue(server.opened.await(5, TimeUnit.SECONDS));
            assertTrue(sendBlocks(server, 1, "[\"203.0.113.7\",\"2001:db8::7\"]").get("applied").getAsBoolean());
            assertTrue(collector.isIpBlocked("::ffff:203.0.113.7"));
            assertTrue(collector.isIpBlocked("2001:0db8:0:0:0:0:0:7"));
            assertFalse(collector.isIpBlocked("203.0.113.8"));
            assertEquals("COMMAND_FAILED", sendBlocks(server, 2, "[\"203.0.113.8\",\"999.1.1.1\"]")
                    .get("code").getAsString());
            assertTrue(collector.isIpBlocked("203.0.113.7"));
            assertFalse(collector.isIpBlocked("203.0.113.8"));
            assertTrue(sendBlocks(server, 3, "[]").get("applied").getAsBoolean());
            assertFalse(collector.isIpBlocked("203.0.113.7"));
        } finally {
            collector.destroy();
            runtime.shutdown();
            server.stop(1000);
        }
    }

    private static int awaitPort(Server server) throws InterruptedException {
        assertTrue(server.ready.await(5, TimeUnit.SECONDS));
        return server.getPort();
    }

    private static JsonObject sendBlocks(Server server, int command, String ips) throws Exception {
        String id = "00000000-0000-0000-0000-00000000000" + command;
        server.send("{\"id\":\"" + id + "\",\"endpoint\":\"ip-blocks\",\"body\":{\"ips\":" + ips + "}}");
        return server.result(id).getAsJsonObject("body");
    }

    private static final class Server extends WebSocketServer {
        final java.util.concurrent.CountDownLatch ready =
                new java.util.concurrent.CountDownLatch(1);
        final java.util.concurrent.CountDownLatch opened =
                new java.util.concurrent.CountDownLatch(1);
        final java.util.concurrent.CountDownLatch firstXlog =
                new java.util.concurrent.CountDownLatch(1);
        final AtomicInteger opens = new AtomicInteger();
        final LinkedBlockingQueue<JsonObject> messages = new LinkedBlockingQueue<JsonObject>();
        volatile WebSocket connection;
        volatile String token;
        volatile String ticket;

        Server() {
            super(new InetSocketAddress("127.0.0.1", 0), 1);
        }

        public void onOpen(WebSocket socket, ClientHandshake handshake) {
            connection = socket;
            token = handshake.getFieldValue("X-Monitor-Token");
            ticket = handshake.getFieldValue("X-Monitor-Ticket");
            opens.incrementAndGet();
            opened.countDown();
        }

        public void onMessage(WebSocket socket, String value) {
            fail("Unexpected text frame");
        }

        void send(String command) {
            connection.send(CollectorWire.encode(new Gson().fromJson(command, Map.class)));
        }

        public void onMessage(WebSocket socket, ByteBuffer frame) {
            byte[] bytes = new byte[frame.remaining()];
            frame.get(bytes);
            JsonObject message = new Gson().toJsonTree(CollectorWire.decode(bytes)).getAsJsonObject();
            messages.offer(message);
            if ("xlog".equals(message.get("type").getAsString())) {
                firstXlog.countDown();
            }
        }

        public void onClose(WebSocket socket, int code, String reason, boolean remote) {}

        public void onError(WebSocket socket, Exception error) {}

        public void onStart() {
            ready.countDown();
        }

        JsonObject message(String type) throws Exception {
            return message(type, System.currentTimeMillis() + MESSAGE_TIMEOUT_MS);
        }

        JsonObject message(String type, long deadline) throws Exception {
            while (System.currentTimeMillis() < deadline) {
                JsonObject value = messages.poll(100, TimeUnit.MILLISECONDS);
                if (value != null && type.equals(value.get("type").getAsString())) {
                    return value;
                }
            }
            throw new AssertionError("Missing message: " + type);
        }

        JsonObject result(String id) throws Exception {
            JsonObject value = message("result");
            assertEquals(id, value.get("id").getAsString());
            return value;
        }
    }
}
