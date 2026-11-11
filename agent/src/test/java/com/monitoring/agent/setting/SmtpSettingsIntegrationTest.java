package com.monitoring.agent.setting;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.PrintWriter;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

@Testcontainers
@SpringBootTest(
        properties = {
            "HERMES_ADMIN_USERNAME=admin",
            "HERMES_ADMIN_PASSWORD_HASH=$2a$10$abcdefghijklmnopqrstuu12345678901234567890123456789012",
            "spring.profiles.active=e2e",
            "hermes.sample-fixtures.enabled=false",
            "hermes.agent-allowed-cidrs=127.0.0.1/32",
            "hermes.agent-allowlist-file="
        })
class SmtpSettingsIntegrationTest {
    @Container
    static final PostgreSQLContainer<?> postgres =
            new PostgreSQLContainer<>("postgres:17.11-bookworm");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", postgres::getJdbcUrl);
        properties.add("spring.datasource.username", postgres::getUsername);
        properties.add("spring.datasource.password", postgres::getPassword);
        properties.add("hermes.master-key", () -> Base64.getEncoder().encodeToString(new byte[32]));
    }

    @Autowired JdbcTemplate db;
    @Autowired WebApplicationContext context;
    @Autowired SmtpSettingsController controller;
    MockMvc mvc;

    private String settings(int port, String security, boolean auth, String password) {
        return """
        {"host":"localhost","port":%d,"security":"%s","authentication":%s,
        "username":"monitor@example.com","password":"%s","senderEmail":"monitor@example.com",
        "senderName":"Monitoring","enabled":true}
        """
                .formatted(port, security, auth, password);
    }

    @BeforeEach
    void setup() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        db.update("delete from smtp_settings");
        db.update("delete from app_users where username='smtp-operator'");
        db.update(
                "insert into app_users(username,password_hash,role) values"
                    + " ('smtp-operator','unused','OPERATOR')");
        db.update(
                "update role_menu_permissions set can_read=false,can_write=false where"
                    + " role='OPERATOR' and menu_id='settings_smtp'");
    }

    @Test
    void saveEncryptsShortPasswordsAndOmissionPreservesTheSecret() throws Exception {
        mvc.perform(
                        put("/api/v1/settings/smtp")
                                .with(user("admin").roles("ADMIN"))
                                .with(csrf())
                                .contentType("application/json")
                                .content(settings(587, "STARTTLS", true, "short-pass")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.passwordConfigured").value(true))
                .andExpect(jsonPath("$.password").doesNotExist());
        byte[] encrypted =
                db.queryForObject("select password_ciphertext from smtp_settings", byte[].class);
        assertNotEquals("short-pass", new String(encrypted, StandardCharsets.UTF_8));
        mvc.perform(
                        put("/api/v1/settings/smtp")
                                .with(user("admin").roles("ADMIN"))
                                .with(csrf())
                                .contentType("application/json")
                                .content(settings(465, "SSL", true, "")))
                .andExpect(status().isOk());
        assertArrayEquals(
                encrypted,
                db.queryForObject("select password_ciphertext from smtp_settings", byte[].class));
        var write =
                new SmtpSettingsController.Write(
                        "localhost",
                        587,
                        "STARTTLS",
                        true,
                        "monitor@example.com",
                        "",
                        "monitor@example.com",
                        "Monitoring",
                        true);
        var sender = controller.sender(write);
        assertEquals("short-pass", sender.getPassword());
        assertEquals(
                "true", sender.getJavaMailProperties().getProperty("mail.smtp.starttls.required"));
        assertEquals(
                "true",
                sender.getJavaMailProperties().getProperty("mail.smtp.ssl.checkserveridentity"));
        assertEquals("5000", sender.getJavaMailProperties().getProperty("mail.smtp.timeout"));
    }

    @Test
    void csrfAndMenuPermissionAreRequiredAndInvalidInputDoesNotSave() throws Exception {
        mvc.perform(
                        put("/api/v1/settings/smtp")
                                .with(user("admin").roles("ADMIN"))
                                .contentType("application/json")
                                .content(settings(587, "STARTTLS", true, "pass")))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/settings/smtp").with(user("smtp-operator").roles("OPERATOR")))
                .andExpect(status().isForbidden());
        db.update(
                "update role_menu_permissions set can_read=true,can_write=true where"
                    + " role='OPERATOR' and menu_id='settings_smtp'");
        mvc.perform(
                        put("/api/v1/settings/smtp")
                                .with(user("smtp-operator").roles("OPERATOR"))
                                .with(csrf())
                                .contentType("application/json")
                                .content(settings(587, "STARTTLS", true, "pass")))
                .andExpect(status().isOk());
        mvc.perform(
                        put("/api/v1/settings/smtp")
                                .with(user("admin").roles("ADMIN"))
                                .with(csrf())
                                .contentType("application/json")
                                .content(settings(70000, "SSL", false, "")))
                .andExpect(status().isBadRequest());
        assertEquals(587, db.queryForObject("select port from smtp_settings", Integer.class));
    }

    @Test
    void explicitTestDeliversOneMailWithoutSavingTheDraft() throws Exception {
        try (var server = new ServerSocket(0)) {
            server.setSoTimeout(10000);
            var received = CompletableFuture.supplyAsync(() -> receive(server));
            String request =
                    "{\"settings\":"
                            + settings(server.getLocalPort(), "NONE", false, "")
                            + ",\"recipient\":\"alerts@example.com\"}";
            mvc.perform(
                            post("/api/v1/settings/smtp/send-test")
                                    .with(user("admin").roles("ADMIN"))
                                    .with(csrf())
                                    .contentType("application/json")
                                    .content(request))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.state").value("SENT"));
            String mail = received.get(10, TimeUnit.SECONDS);
            assertTrue(mail.contains("alerts@example.com"));
            assertTrue(mail.contains("Subject:"));
            assertEquals(0, db.queryForObject("select count(*) from smtp_settings", Integer.class));
        }
    }

    // 외부 SMTP에 접근하지 않는 로컬 테스트 수신기
    private String receive(ServerSocket server) {
        try (var socket = server.accept();
                var reader =
                        new BufferedReader(
                                new InputStreamReader(
                                        socket.getInputStream(), StandardCharsets.UTF_8));
                var writer =
                        new PrintWriter(socket.getOutputStream(), true, StandardCharsets.UTF_8)) {
            socket.setSoTimeout(10000);
            writer.print("220 localhost test\r\n");
            writer.flush();
            StringBuilder message = new StringBuilder();
            boolean data = false;
            String line;
            while ((line = reader.readLine()) != null) {
                if (data) {
                    if (".".equals(line)) {
                        data = false;
                        writer.print("250 accepted\r\n");
                    } else {
                        message.append(line).append('\n');
                    }
                } else if (line.startsWith("DATA")) {
                    data = true;
                    writer.print("354 continue\r\n");
                } else if (line.startsWith("QUIT")) {
                    writer.print("221 bye\r\n");
                    writer.flush();
                    break;
                } else {
                    writer.print("250 localhost\r\n");
                }
                writer.flush();
            }
            return message.toString();
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }
}
