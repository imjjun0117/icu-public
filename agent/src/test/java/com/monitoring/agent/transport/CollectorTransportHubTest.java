package com.monitoring.agent.transport;

import com.monitoring.agent.collection.SnapshotPersistence;
import com.monitoring.agent.security.TokenCipher;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.http.server.ServletServerHttpResponse;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.BinaryMessage;
import com.monitoring.wire.CollectorWire;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

// 일회용 승인·토큰 인증·기존 소켓 명령 및 미사용 XLog 폐기 검증
class CollectorTransportHubTest {
    @Test
    void startIssuesOneTicketAndAuthenticatesOnlyOnceThenRoutesCommandsOverSocket()
            throws Exception {
        String token = "01234567890123456789012345678901";
        ObjectMapper json = new ObjectMapper();
        TokenCipher cipher = new TokenCipher(Base64.getEncoder().encodeToString(new byte[32]));
        var encrypted = cipher.encrypt(token);
        JdbcTemplate db = mock(JdbcTemplate.class);
        HttpServer collector = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        LinkedBlockingQueue<String> tickets = new LinkedBlockingQueue<>();
        collector.createContext(
                "/monitor/v1/connection/start",
                request -> {
                    assertEquals(token, request.getRequestHeaders().getFirst("X-Monitor-Token"));
                    tickets.offer(
                            json.readTree(request.getRequestBody()).path("ticket").asString());
                    byte[] response = "{\"state\":\"CONNECTING\"}".getBytes(StandardCharsets.UTF_8);
                    request.getResponseHeaders().set("Content-Type", "application/json");
                    request.sendResponseHeaders(202, response.length);
                    request.getResponseBody().write(response);
                    request.close();
                });
        collector.start();
        String base = "http://127.0.0.1:" + collector.getAddress().getPort();
        Map<String, Object> config =
                new java.util.HashMap<>(Map.of(
                        "transport_mode",
                        "NONE",
                        "agent_base_url",
                        base,
                        "token_ciphertext",
                        encrypted.ciphertext(),
                        "token_iv",
                        encrypted.iv(),
                        "xlog_enabled",
                        false,
                        "poll_interval_seconds",
                        60));
        when(db.queryForList(anyString(), eq("sample-a"), eq("prod"))).thenReturn(List.of(config));
        when(db.update(contains("set transport_mode"), anyString(), eq("sample-a"), eq("prod")))
                .thenAnswer(call -> {
                    config.put("transport_mode", call.getArgument(1));
                    return 1;
                });
        when(db.queryForObject(anyString(), eq(Boolean.class), eq(base))).thenReturn(true);
        when(db.queryForList(contains("agent_base_url"), eq(base)))
                .thenReturn(List.of(Map.of("project_id", "sample-a", "instance_id", "prod")));
        CollectorTransportHub hub =
                new CollectorTransportHub(
                        db, cipher, json, mock(SnapshotPersistence.class), mock(TransactionTemplate.class), "127.0.0.1/32", "", "");
        try {
            assertEquals("IDLE", hub.status("sample-a", "prod").get("state"));
            assertFalse(hub.startOnStartup("sample-a", "prod"));
            assertFalse(hub.reconnect("sample-a", "prod"));
            assertTrue(tickets.isEmpty());
            assertEquals(true, hub.startManually("sample-a", "prod").get("connection_enabled"));
            assertFalse(hub.startOnStartup("sample-a", "prod"));
            assertFalse(hub.reconnect("sample-a", "prod"));
            hub.startManually("sample-a", "prod");
            String ticket = tickets.poll(3, TimeUnit.SECONDS);
            assertNotNull(ticket);
            assertNull(tickets.poll(100, TimeUnit.MILLISECONDS));
            assertFalse(handshake(hub, "f".repeat(64), token, new java.util.HashMap<>()));
            Map<String, Object> attributes = new java.util.HashMap<>();
            assertTrue(handshake(hub, ticket, token, attributes));
            assertEquals("sample-a/prod", attributes.get("instance"));
            assertFalse(handshake(hub, ticket, token, new java.util.HashMap<>()));
            WebSocketSession session = mock(WebSocketSession.class);
            when(session.getAttributes()).thenReturn(attributes);
            when(session.getId()).thenReturn("connection-1");
            when(session.isOpen()).thenReturn(true);
            doAnswer(
                            invocation -> {
                                var command =
                                        json.valueToTree(CollectorWire.decode(
                                                ((BinaryMessage) invocation.getArgument(0)).getPayload().array()));
                                hub.handleBinaryMessage(
                                        session,
                                        new BinaryMessage(
                                                CollectorWire.encode(
                                                        Map.of(
                                                                "type",
                                                                "result",
                                                                "id",
                                                                command.path("id").asString(),
                                                                "body",
                                                                Map.of("code", "OK")))));
                                return null;
                            })
                    .when(session)
                    .sendMessage(any());
            hub.afterConnectionEstablished(session);
            assertEquals("CONNECTED", hub.status("sample-a", "prod").get("state"));
            assertFalse(hub.reconnect("sample-a", "prod"));
            assertEquals(
                    "OK",
                    json.readTree(hub.request(base, "info", null, null)).path("code").asString());
            hub.handleBinaryMessage(session, new BinaryMessage(CollectorWire.batch(List.of(), 0)));
            Thread.sleep(100);
            verify(session, never()).close(CloseStatus.SERVER_ERROR);
            verify(db, never())
                    .batchUpdate(contains("insert into xlog_events"), org.mockito.ArgumentMatchers.<Object[]>anyList());
            config.put("xlog_enabled", true);
            for (int i = 0; i < 20; i++) {
                hub.handleBinaryMessage(session,
                        new BinaryMessage(CollectorWire.batch(List.of(), 3)));
            }
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
            while (!Long.valueOf(60).equals(hub.status("sample-a", "prod").get("dropped"))
                    && System.nanoTime() < deadline) {
                Thread.sleep(10);
            }
            assertEquals(60L, hub.status("sample-a", "prod").get("dropped"));
            hub.afterConnectionClosed(session, CloseStatus.NORMAL);
            assertEquals("CLOSED", hub.status("sample-a", "prod").get("state"));
            assertEquals(0L, hub.status("sample-a", "prod").get("dropped"));
            assertFalse(hub.startOnStartup("sample-a", "prod"));
            assertThrows(
                    IllegalStateException.class, () -> hub.request(base, "snapshot", null, null));
            assertNull(tickets.poll(100, TimeUnit.MILLISECONDS));
            assertTrue(hub.reconnect("sample-a", "prod"));
            String retryTicket = tickets.poll(3, TimeUnit.SECONDS);
            assertNotNull(retryTicket);
            assertNotEquals(ticket, retryTicket);
            assertFalse(hub.reconnect("sample-a", "prod"));
            Map<String, Object> lateAttributes = new java.util.HashMap<>();
            assertTrue(handshake(hub, retryTicket, token, lateAttributes));
            assertEquals(false, hub.stopManually("sample-a", "prod").get("connection_enabled"));
            assertEquals("NONE", config.get("transport_mode"));
            WebSocketSession late = mock(WebSocketSession.class);
            when(late.getAttributes()).thenReturn(lateAttributes);
            hub.afterConnectionEstablished(late);
            verify(late).close(CloseStatus.POLICY_VIOLATION);
            assertFalse(hub.reconnect("sample-a", "prod"));
        } finally {
            hub.destroy();
            collector.stop(0);
        }
    }

    @Test
    void reusesValidatedMetadataOnlyOnTheSameConnection() throws Exception {
        var db = mock(JdbcTemplate.class);
        var snapshots = mock(SnapshotPersistence.class);
        var json = new ObjectMapper();
        var hub = new CollectorTransportHub(db, mock(TokenCipher.class), json, snapshots,
                mock(TransactionTemplate.class), "", "", "");
        when(db.queryForList(contains("from instances i"), eq("sample-a"), eq("local-01")))
                .thenReturn(List.of(Map.of("transport_mode", "WSS", "xlog_enabled", false,
                        "poll_interval_seconds", 5)));
        var session = mock(WebSocketSession.class);
        when(session.getAttributes()).thenReturn(Map.of("instance", "sample-a/local-01"));
        when(session.getId()).thenReturn("first");
        when(session.isOpen()).thenReturn(true);
        doAnswer(call -> {
            var command = CollectorWire.decode(((BinaryMessage) call.getArgument(0)).getPayload().array());
            hub.handleBinaryMessage(session, new BinaryMessage(CollectorWire.encode(
                    Map.of("type", "result", "id", command.get("id"), "body", Map.of()))));
            return null;
        }).when(session).sendMessage(any());
        try {
            hub.afterConnectionEstablished(session);
            var metrics = json.readValue(java.nio.file.Files.readAllBytes(
                    java.nio.file.Path.of("../fixtures/agent-snapshot.json")), Map.class);
            var info = Map.of("schema_version", "1.0", "agent_version", "2.0.0",
                    "observed_at", metrics.get("observed_at"), "identity", metrics.remove("identity"),
                    "attributes", Map.of("display_name", "Sample", "environment", "test",
                            "host_name", "localhost", "context_path", ""),
                    "capabilities", List.of("JVM"), "checks", List.of());
            var first = CollectorWire.encode(Map.of("type", "snapshot", "info", info, "snapshot", metrics));
            var update = CollectorWire.encode(Map.of("type", "snapshot", "snapshot", metrics));
            hub.handleBinaryMessage(session, new BinaryMessage(first));
            hub.handleBinaryMessage(session, new BinaryMessage(update));
            verify(snapshots, timeout(4000).times(2)).save(eq("sample-a"), eq("local-01"),
                    eq(json.valueToTree(info)), argThat(v -> "sample-a".equals(
                            v.path("identity").path("project_id").asString())), any());
            hub.afterConnectionClosed(session, CloseStatus.NORMAL);
            when(session.getId()).thenReturn("second");
            hub.afterConnectionEstablished(session);
            hub.handleBinaryMessage(session, new BinaryMessage(update));
            verify(session).close(CloseStatus.BAD_DATA);
        } finally {
            hub.destroy();
        }
    }

    @Test
    void startupPreservesManualStopBeforeItsTurn() throws Exception {
        JdbcTemplate db = mock(JdbcTemplate.class);
        TokenCipher cipher = new TokenCipher(Base64.getEncoder().encodeToString(new byte[32]));
        CollectorTransportHub hub =
                new CollectorTransportHub(
                        db,
                        cipher,
                        new ObjectMapper(),
                        mock(SnapshotPersistence.class),
                        mock(TransactionTemplate.class),
                        "127.0.0.1/32",
                        "",
                        "");
        try {
            hub.stop("sample-a", "prod");
            assertFalse(hub.startOnStartup("sample-a", "prod"));
            assertFalse(hub.reconnect("sample-a", "prod"));
            verifyNoInteractions(db);
        } finally {
            hub.destroy();
        }
    }

    @Test
    void deliversOnlyTheConnectedInstanceRulesAndRecognizesAcknowledgement() throws Exception {
        JdbcTemplate db = mock(JdbcTemplate.class);
        ObjectMapper json = new ObjectMapper();
        CollectorTransportHub hub = new CollectorTransportHub(
                db, new TokenCipher(Base64.getEncoder().encodeToString(new byte[32])), json,
                mock(SnapshotPersistence.class), mock(TransactionTemplate.class), "", "", "");
        WebSocketSession session = mock(WebSocketSession.class);
        when(session.getAttributes()).thenReturn(Map.of("instance", "sample/prod"));
        when(session.getId()).thenReturn("ip-block-test");
        when(session.isOpen()).thenReturn(true);
        when(db.queryForList(contains("from instances i"), eq("sample"), eq("prod")))
                .thenReturn(List.of(Map.of("xlog_enabled", false, "poll_interval_seconds", 60,
                        "transport_mode", "WSS")));
        when(db.queryForList(contains("i.ip_block_revision <> ?"), eq("sample"), eq("prod"), eq(-1L)))
                .thenReturn(List.of(Map.of("ip_block_revision", 1L, "ips", "[\"203.0.113.7\"]")));
        var delivered = new LinkedBlockingQueue<String>();
        doAnswer(invocation -> {
            var request = json.valueToTree(CollectorWire.decode(((BinaryMessage) invocation.getArgument(0)).getPayload().array()));
            Map<String, ?> response = "configure".equals(request.path("endpoint").asString())
                    ? Map.of("ip_blocking", true, "xlog_filtering", true) : Map.of("applied", true);
            hub.handleBinaryMessage(session, new BinaryMessage(CollectorWire.encode(
                    Map.of("type", "result", "id", request.path("id").asString(), "body", response))));
            if ("ip-blocks".equals(request.path("endpoint").asString())) {
                delivered.add(request.path("body").path("ips").get(0).asString());
            }
            return null;
        }).when(session).sendMessage(any());
        try {
            hub.afterConnectionEstablished(session);
            hub.configure("sample", "prod");
            assertTrue(hub.ipBlockingAvailable("sample", "prod"));
            assertEquals("SUPPORTED", hub.xlogSupport("sample", "prod"));
            assertFalse(hub.ipBlocksApplied("sample", "prod", 1));
            hub.syncIpBlocks();
            assertEquals("203.0.113.7", delivered.poll(3, TimeUnit.SECONDS));
            assertTimeoutPreemptively(java.time.Duration.ofSeconds(3), () -> {
                while (!hub.ipBlocksApplied("sample", "prod", 1)) {
                    Thread.sleep(5);
                }
            });
            assertFalse(hub.ipBlocksApplied("sample", "prod", 2));
            hub.afterConnectionClosed(session, CloseStatus.NORMAL);
            assertFalse(hub.ipBlocksApplied("sample", "prod", 1));
        } finally {
            hub.destroy();
        }
    }

    private static boolean handshake(
            CollectorTransportHub hub,
            String ticket,
            String token,
            Map<String, Object> attributes) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/collector/connect");
        request.addHeader("X-Monitor-Ticket", ticket);
        request.addHeader("X-Monitor-Token", token);
        return hub.beforeHandshake(
                new ServletServerHttpRequest(request),
                new ServletServerHttpResponse(new MockHttpServletResponse()),
                hub,
                attributes);
    }
}
