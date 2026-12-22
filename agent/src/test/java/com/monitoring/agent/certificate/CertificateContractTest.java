package com.monitoring.agent.certificate;

import com.monitoring.agent.metric.ThresholdResolver;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CertificateContractTest {
    @Test
    void singleCertificateIncludesEffectiveThresholds() {
        var db = mock(JdbcTemplate.class);
        var thresholds = mock(ThresholdResolver.class);
        var controller = new CertificateController(db, mock(CertificateCheckService.class), thresholds);
        Map<String, Object> row = new HashMap<>();
        row.put("project_id", "sample-a");
        row.put("certificate_target_id", 17L);
        when(db.queryForObject(anyString(), eq(Long.class), any(Object[].class))).thenReturn(1L);
        when(db.queryForList(anyString(), any(Object[].class))).thenReturn(List.of(row));
        when(thresholds.resolveCertificate("sample-a", 17L))
                .thenReturn(new ThresholdResolver.Limits(45, 14));

        var certificate = controller.list(0, 20, "hostname,asc", "sample-a", "prod", null).items().getFirst();
        verify(db).queryForList(org.mockito.ArgumentMatchers.contains("(b.instance_id is null or b.instance_id=?)"),
                eq("sample-a"), eq("prod"), eq(20), eq(0));
        assertEquals(45d, certificate.get("warning_days"));
        assertEquals(14d, certificate.get("critical_days"));
    }

    @Test
    void failuresExplainDnsTimeoutAndExpiredCertificates() {
        assertEquals(
                "TLS_DNS_ERROR",
                CertificateCheckService.failureCode(new java.net.UnknownHostException()));
        assertEquals(
                "TLS_TIMEOUT",
                CertificateCheckService.failureCode(new java.net.SocketTimeoutException()));
        var handshake = new javax.net.ssl.SSLHandshakeException("hidden details");
        handshake.initCause(new java.security.cert.CertificateExpiredException());
        assertEquals("TLS_CERTIFICATE_EXPIRED", CertificateCheckService.failureCode(handshake));
    }

    @Test
    void resultCarriesSerialAndFullValidityWindow() {
        Instant notBefore = Instant.parse("2026-01-01T00:00:00Z");
        Instant notAfter = Instant.parse("2027-01-01T00:00:00Z");
        CertificateChecker.Result result =
                new CertificateChecker.Result(
                        "subject",
                        "issuer",
                        "01ab",
                        notBefore,
                        notAfter,
                        120,
                        true,
                        true,
                        "SHA256withRSA",
                        "UP");
        assertEquals("01ab", result.serialNumber());
        assertEquals(notBefore, result.notBefore());
        assertEquals(notAfter, result.notAfter());
    }

    @Test
    void certificateDayStatusUsesTheSuppliedLiveThresholds() {
        CertificateChecker checker = new CertificateChecker();
        ThresholdResolver.Limits limits = new ThresholdResolver.Limits(45d, 14d);
        assertEquals("UP", checker.status(46, "SHA256withRSA", limits));
        assertEquals("WARN", checker.status(20, "SHA256withRSA", limits));
        assertEquals("DOWN", checker.status(14, "SHA256withRSA", limits));
    }

    @Test
    void immediateCheckOnlyQueuesWorkBeforeReturningAccepted() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        CertificateCheckService checks = mock(CertificateCheckService.class);
        when(checks.submit(1L)).thenReturn(CertificateCheckService.Submission.ACCEPTED);
        CertificateController controller = new CertificateController(db, checks, mock(ThresholdResolver.class));
        ResponseEntity<java.util.Map<String, String>> response = controller.check(1L);
        assertEquals(HttpStatus.ACCEPTED, response.getStatusCode());
        assertEquals("ACCEPTED", response.getBody().get("status"));
        verifyNoInteractions(db);
    }

    @Test
    void targetEditInvalidatesLatestAndRejectsWhitespaceHostnamesAtTheServerBoundary() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        CertificateCheckService checks = mock(CertificateCheckService.class);
        CertificateController controller = new CertificateController(db, checks, mock(ThresholdResolver.class));
        CertificateController.Target changed =
                new CertificateController.Target(
                        "sample-a", "new.example", 443, "new.example", true, 60);

        controller.update(17L, changed);

        org.mockito.InOrder order = org.mockito.Mockito.inOrder(db);
        order.verify(db)
                .update(
                        org.mockito.ArgumentMatchers.contains("target_version"),
                        org.mockito.ArgumentMatchers.any(Object[].class));
        order.verify(db)
                .update(
                        org.mockito.ArgumentMatchers.contains("delete from certificate_latest"),
                        org.mockito.ArgumentMatchers.eq(17L));
        org.junit.jupiter.api.Assertions.assertThrows(
                IllegalArgumentException.class,
                () ->
                        controller.update(
                                17L,
                                new CertificateController.Target(
                                        "sample-a", "bad host", 443, "bad host", true, 60)));
    }
}
