package com.monitoring.agent.setting;

import com.monitoring.agent.security.TokenCipher;

import jakarta.mail.AuthenticationFailedException;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.InternetAddress;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.Properties;
import java.util.Set;

// 전역 SMTP 설정 조회·저장과 명시적인 연결·발송 테스트 처리
@RestController
@RequestMapping("/api/v1/settings/smtp")
public class SmtpSettingsController {
    private final JdbcTemplate db;
    private final TokenCipher cipher;

    public SmtpSettingsController(JdbcTemplate db, TokenCipher cipher) {
        this.db = db;
        this.cipher = cipher;
    }

    @GetMapping
    Settings get() {
        List<Stored> rows = stored();
        return rows.isEmpty()
                ? new Settings("", 587, "STARTTLS", true, "", false, "", "Monitoring 모니터링", false)
                : rows.getFirst().settings();
    }

    @PutMapping
    @Transactional
    Settings save(@RequestBody Write value) {
        validate(value);
        TokenCipher.EncryptedToken encrypted = null;
        if (value.password() != null && !value.password().isEmpty()) {
            encrypted = cipher.encryptSecret(value.password());
        }
        List<Stored> rows = stored();
        Stored previous = rows.isEmpty() ? null : rows.getFirst();
        if (value.authentication()
                && encrypted == null
                && (previous == null || previous.data() == null)) {
            throw new IllegalArgumentException("SMTP_PASSWORD_REQUIRED");
        }
        db.update(
                """
                insert into smtp_settings(
                    singleton
                    ,host
                    ,port
                    ,security
                    ,authentication
                    ,username
                    ,password_ciphertext
                    ,password_iv
                    ,sender_email
                    ,sender_name
                    ,enabled)
                values (true, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                on conflict (singleton) do update set
                    host = excluded.host
                    ,port = excluded.port
                    ,security = excluded.security
                    ,authentication = excluded.authentication
                    ,username = excluded.username
                    ,password_ciphertext = excluded.password_ciphertext
                    ,password_iv = excluded.password_iv
                    ,sender_email = excluded.sender_email
                    ,sender_name = excluded.sender_name
                    ,enabled = excluded.enabled
                    ,updated_at = now()
                """,
                value.host().trim(),
                value.port(),
                value.security(),
                value.authentication(),
                value.username().trim(),
                encrypted != null
                        ? encrypted.ciphertext()
                        : previous == null ? null : previous.data(),
                encrypted != null ? encrypted.iv() : previous == null ? null : previous.iv(),
                value.senderEmail().trim(),
                value.senderName().trim(),
                value.enabled());
        return get();
    }

    @PostMapping("/connect")
    Result connect(@RequestBody Write value) {
        validate(value);
        try {
            sender(value).testConnection();
            return new Result("CONNECTED", "SMTP_CONNECTED", Instant.now());
        } catch (AuthenticationFailedException error) {
            return new Result("FAILED", "SMTP_AUTH_FAILED", Instant.now());
        } catch (MessagingException error) {
            return new Result("FAILED", "SMTP_CONNECTION_FAILED", Instant.now());
        }
    }

    @PostMapping("/send-test")
    Result send(@RequestBody TestMail value) {
        if (value == null) {
            throw new IllegalArgumentException("SMTP_INVALID");
        }
        validate(value.settings());
        validateEmail(value.recipient());
        try {
            JavaMailSenderImpl sender = sender(value.settings());
            var message = sender.createMimeMessage();
            var helper = new MimeMessageHelper(message, "UTF-8");
            helper.setFrom(value.settings().senderEmail(), value.settings().senderName());
            helper.setTo(value.recipient());
            helper.setSubject("Monitoring 테스트 메일");
            helper.setText("Monitoring SMTP 설정의 테스트 메일입니다.", false);
            sender.send(message);
            return new Result("SENT", "SMTP_TEST_SENT", Instant.now());
        } catch (MessagingException | MailException | java.io.UnsupportedEncodingException error) {
            // 서버 응답에는 인증 정보가 포함될 수 있어 원문을 반환하지 않음
            return new Result("FAILED", "SMTP_SEND_FAILED", Instant.now());
        }
    }

    JavaMailSenderImpl sender(Write value) {
        var sender = new JavaMailSenderImpl();
        sender.setHost(value.host().trim());
        sender.setPort(value.port());
        sender.setDefaultEncoding("UTF-8");
        Properties properties = sender.getJavaMailProperties();
        properties.setProperty("mail.smtp.connectiontimeout", "5000");
        properties.setProperty("mail.smtp.timeout", "5000");
        properties.setProperty("mail.smtp.writetimeout", "5000");
        properties.setProperty("mail.smtp.ssl.checkserveridentity", "true");
        properties.setProperty("mail.smtp.auth", Boolean.toString(value.authentication()));
        properties.setProperty(
                "mail.smtp.starttls.enable", Boolean.toString("STARTTLS".equals(value.security())));
        properties.setProperty(
                "mail.smtp.starttls.required",
                Boolean.toString("STARTTLS".equals(value.security())));
        properties.setProperty(
                "mail.smtp.ssl.enable", Boolean.toString("SSL".equals(value.security())));
        if (value.authentication()) {
            String password = value.password();
            if (password == null || password.isEmpty()) {
                List<Stored> rows = stored();
                if (rows.isEmpty() || rows.getFirst().data() == null) {
                    throw new IllegalArgumentException("SMTP_PASSWORD_REQUIRED");
                }
                Stored previous = rows.getFirst();
                password = cipher.decrypt(previous.data(), previous.iv());
            }
            sender.setUsername(value.username().trim());
            sender.setPassword(password);
        }
        return sender;
    }

    private List<Stored> stored() {
        return db.query(
                """
                select
                    host
                    ,port
                    ,security
                    ,authentication
                    ,username
                    ,password_ciphertext
                    ,password_iv
                    ,sender_email
                    ,sender_name
                    ,enabled
                from smtp_settings
                where singleton
                """,
                (rs, index) ->
                        new Stored(
                                new Settings(
                                        rs.getString("host"),
                                        rs.getInt("port"),
                                        rs.getString("security"),
                                        rs.getBoolean("authentication"),
                                        rs.getString("username"),
                                        rs.getBytes("password_ciphertext") != null,
                                        rs.getString("sender_email"),
                                        rs.getString("sender_name"),
                                        rs.getBoolean("enabled")),
                                rs.getBytes("password_ciphertext"),
                                rs.getBytes("password_iv")));
    }

    private void validate(Write value) {
        if (value == null
                || value.host() == null
                || !value.host().trim().matches("[A-Za-z0-9][A-Za-z0-9.-]{0,252}")
                || value.port() < 1
                || value.port() > 65535
                || value.security() == null
                || !Set.of("NONE", "STARTTLS", "SSL").contains(value.security())
                || value.username() == null
                || value.username().length() > 254
                || value.authentication() && value.username().isBlank()
                || value.password() != null && value.password().length() > 4096
                || value.senderName() == null
                || value.senderName().length() > 100
                || value.senderName().contains("\r")
                || value.senderName().contains("\n")) {
            throw new IllegalArgumentException("SMTP_INVALID");
        }
        validateEmail(value.senderEmail());
    }

    private void validateEmail(String value) {
        if (value == null || value.length() > 254 || value.contains("\r") || value.contains("\n")) {
            throw new IllegalArgumentException("SMTP_EMAIL_INVALID");
        }
        try {
            InternetAddress address = new InternetAddress(value, true);
            address.validate();
            if (!address.getAddress().equals(value) || !value.contains("@")) {
                throw new IllegalArgumentException("SMTP_EMAIL_INVALID");
            }
        } catch (MessagingException error) {
            throw new IllegalArgumentException("SMTP_EMAIL_INVALID");
        }
    }

    public record Write(
            String host,
            int port,
            String security,
            boolean authentication,
            String username,
            String password,
            String senderEmail,
            String senderName,
            boolean enabled) {}

    public record Settings(
            String host,
            int port,
            String security,
            boolean authentication,
            String username,
            boolean passwordConfigured,
            String senderEmail,
            String senderName,
            boolean enabled) {}

    public record Result(String state, String code, Instant checkedAt) {}

    public record TestMail(Write settings, String recipient) {}

    private record Stored(Settings settings, byte[] data, byte[] iv) {}
}
