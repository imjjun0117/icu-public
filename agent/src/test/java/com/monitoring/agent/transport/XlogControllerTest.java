package com.monitoring.agent.transport;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.LinkedHashMap;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.ObjectMapper;

class XlogControllerTest {
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void skipsTimingAggregationOnlyWhenExplicitlyRequested(boolean includeTimings) throws Exception {
        JdbcTemplate db = mock(JdbcTemplate.class);
        var summary = new LinkedHashMap<String, Object>();
        summary.put("count", 123L);
        summary.put("errors", 7L);
        summary.put("average_ms", includeTimings ? 80d : null);
        summary.put("p95_ms", includeTimings ? 150d : null);
        when(db.queryForMap(anyString(), any(Object[].class))).thenReturn(summary);
        var mvc =
                MockMvcBuilders.standaloneSetup(
                                new XlogController(db, new ObjectMapper(), mock(CollectorTransportHub.class)))
                        .build();
        var request =
                get("/api/v1/xlog")
                        .param("project", "example")
                        .param("instance", "prod")
                        .param("minutes", "1440")
                        .param("path", "/requests")
                        .param("page", "0");
        if (!includeTimings) {
            request.param("include_timings", "false");
        }

        mvc.perform(request)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.count").value(123))
                .andExpect(jsonPath("$.summary.errors").value(7));

        var sql = ArgumentCaptor.forClass(String.class);
        var arguments = ArgumentCaptor.forClass(Object[].class);
        verify(db).queryForMap(sql.capture(), arguments.capture());
        assertTrue(sql.getValue().contains("count(*) as count"));
        assertTrue(sql.getValue().contains("strpos(e.payload->>'path', ?) > 0"));
        org.junit.jupiter.api.Assertions.assertArrayEquals(
                new Object[] {"example", "example", "prod", "prod", arguments.getValue()[4], "/requests", false},
                arguments.getValue());
        if (includeTimings) {
            assertTrue(sql.getValue().contains("percentile_cont(0.95)"));
            assertTrue(sql.getValue().contains("avg("));
        } else {
            assertFalse(sql.getValue().contains("percentile_cont"));
            assertFalse(sql.getValue().contains("avg("));
        }
    }
}
