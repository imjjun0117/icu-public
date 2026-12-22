package com.monitoring.agent.incident;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class TargetIncidentRulesTest {
    @Test
    void staleAndIncompleteSamplesCannotCloseAnIncident() {
        var rule = new HashMap<String, Object>();
        rule.put("project_id", "project");
        rule.put("instance_id", "prod");
        rule.put("id", "login");
        rule.put("enabled", true);
        rule.put("failures", 2);
        rule.put("failed", 1L);
        rule.put("sample_time", 10L);
        rule.put("last_status", "DOWN");
        var db = mock(JdbcTemplate.class);
        when(db.queryForList(anyString())).thenReturn(List.of(rule));
        var rules = new TargetIncidentRules(db);
        var row = new HashMap<String, Object>(rule);
        row.put("kind", "CHECK");
        row.put("check_category", "API");
        row.put("subject_id", "login");
        row.put("observed_at", 10L);

        assertTrue(rules.apply(row, true));
        assertEquals("UNKNOWN", row.get("status"));
        rule.put("failed", 2L);
        assertTrue(rules.apply(row, true));
        assertEquals("DOWN", row.get("status"));
        assertEquals("API 점검 실패 2회 연속", row.get("rule_reason"));

        row.put("observed_at", 11L);
        assertTrue(rules.apply(row, true));
        assertEquals("UNKNOWN", row.get("status"));
        assertNull(row.get("rule_reason"));
    }
}
