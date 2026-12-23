package com.monitoring.agent.transport;

import static org.mockito.AdditionalMatchers.not;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Map;

class IpBlockControllerTest {
    private static final String URL = "/api/v1/projects/sample/instances/prod/ip-blocks";
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final CollectorTransportHub hub = mock(CollectorTransportHub.class);
    private final org.springframework.test.web.servlet.MockMvc mvc =
            MockMvcBuilders.standaloneSetup(new IpBlockController(db, hub, new ObjectMapper()))
                    .build();

    @AfterEach
    void clearAuthentication() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void operatorCannotReadOrWriteRules() throws Exception {
        authenticate("OPERATOR");
        mvc.perform(get(URL)).andExpect(status().isForbidden());
        mvc.perform(
                        put(URL).contentType("application/json")
                                .content("{\"ip\":\"203.0.113.7\",\"blocked\":true}"))
                .andExpect(status().isForbidden());
        verifyNoInteractions(db, hub);
    }

    @ParameterizedTest
    @ValueSource(
            strings = {"example.com", "203.0.113.0/24", "999.0.0.1", ":::", "203.0.113.7,10.1.1.1"})
    void rejectsValuesOtherThanASingleIp(String ip) throws Exception {
        authenticate("ADMIN");
        mvc.perform(
                        put(URL).contentType("application/json")
                                .content("{\"ip\":\"" + ip + "\",\"blocked\":true}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(db, hub);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "\"requester\":\"Operations\","})
    void recordsAuthenticatedAccountAndReportsOnlyAcknowledgedRevisionAsApplied(String legacyField) throws Exception {
        authenticate("ADMIN");
        when(hub.ipBlockingAvailable("sample", "prod")).thenReturn(true);
        when(db.queryForList(contains("for update of i"), eq("sample"), eq("prod")))
                .thenReturn(
                        List.of(Map.of("eligible", true, "ips", "[]", "details", "{}", "ip_block_revision", 0L)));
        mvc.perform(
                        put(URL).contentType("application/json")
                                .content("""
                                        {"ip":"::ffff:203.0.113.7","blocked":true,
                                         %s"reason":" Repeated requests "}
                                        """.formatted(legacyField)))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.ips[0]").value("203.0.113.7"))
                .andExpect(jsonPath("$.details['203.0.113.7'].requester").value("tester"))
                .andExpect(jsonPath("$.details['203.0.113.7'].reason").value("Repeated requests"))
                .andExpect(jsonPath("$.applied").value(false));
        verify(db)
                .update(
                        contains("ip_block_revision + 1"),
                        eq("[\"203.0.113.7\"]"),
                        eq("{\"203.0.113.7\":{\"requester\":\"tester\",\"reason\":\"Repeated requests\"}}"),
                        eq("sample"),
                        eq("prod"));

        when(db.queryForList(not(contains("for update")), eq("sample"), eq("prod")))
                .thenReturn(
                        List.of(
                                Map.of(
                                        "eligible",
                                        true,
                                        "ips",
                                        "[\"203.0.113.7\"]",
                                        "details",
                                        "{\"203.0.113.7\":{\"requester\":\"tester\",\"reason\":\"Repeated requests\"}}",
                                        "ip_block_revision",
                                        1L)));
        when(hub.ipBlocksApplied("sample", "prod", 1L)).thenReturn(true);
        mvc.perform(get(URL))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.details['203.0.113.7'].requester").value("tester"))
                .andExpect(jsonPath("$.applied").value(true));
    }

    @Test
    void rejectsBlankReason() throws Exception {
        authenticate("ADMIN");
        mvc.perform(put(URL).contentType("application/json")
                        .content("""
                                {"ip":"203.0.113.7","blocked":true,"requester":"Operations","reason":" "}
                                """))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(db, hub);
    }

    @Test
    void disconnectedCollectorRejectsNewBlocksButAcceptsRemoval() throws Exception {
        authenticate("ADMIN");
        when(db.queryForList(contains("for update of i"), eq("sample"), eq("prod")))
                .thenReturn(
                        List.of(
                                Map.of(
                                        "eligible",
                                        true,
                                        "ips",
                                        "[\"203.0.113.7\"]",
                                        "details",
                                        "{\"203.0.113.7\":{\"requester\":\"Operations\",\"reason\":\"Repeated requests\"}}",
                                        "ip_block_revision",
                                        1L)));
        mvc.perform(
                        put(URL).contentType("application/json")
                                .content("{\"ip\":\"203.0.113.8\",\"blocked\":true}"))
                .andExpect(status().isConflict());
        mvc.perform(
                        put(URL).contentType("application/json")
                                .content("{\"ip\":\"203.0.113.7\",\"blocked\":false}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.ips").isEmpty())
                .andExpect(jsonPath("$.details").isEmpty())
                .andExpect(jsonPath("$.applied").value(false));
        verify(db).update(contains("ip_block_revision + 1"), eq("[]"), eq("{}"), eq("sample"), eq("prod"));
    }

    private void authenticate(String role) {
        SecurityContextHolder.getContext()
                .setAuthentication(
                        UsernamePasswordAuthenticationToken.authenticated(
                                "tester",
                                null,
                                List.of(new SimpleGrantedAuthority("ROLE_" + role))));
    }
}
