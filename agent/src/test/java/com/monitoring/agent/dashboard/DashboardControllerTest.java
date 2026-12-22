package com.monitoring.agent.dashboard;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class DashboardControllerTest {
    @Test
    void preservesHistoryByDefaultAndAllowsSummaryOnlyRequests() throws Exception {
        DashboardQuery query = mock(DashboardQuery.class);
        when(query.dashboard("24h", "", "", true)).thenReturn(Map.of());
        when(query.dashboard("15m", "example", "prod", false)).thenReturn(Map.of());
        var mvc = MockMvcBuilders.standaloneSetup(new DashboardController(query)).build();

        mvc.perform(get("/api/v1/dashboard")).andExpect(status().isOk());
        mvc.perform(
                        get("/api/v1/dashboard")
                                .param("period", "15m")
                                .param("project", "example")
                                .param("instance", "prod")
                                .param("include_history", "false"))
                .andExpect(status().isOk());

        verify(query).dashboard("24h", "", "", true);
        verify(query).dashboard("15m", "example", "prod", false);
    }
}
