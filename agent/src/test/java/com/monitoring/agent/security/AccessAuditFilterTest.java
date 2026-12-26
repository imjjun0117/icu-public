package com.monitoring.agent.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.doReturn;

import jakarta.servlet.DispatcherType;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.util.ContentCachingResponseWrapper;

class AccessAuditFilterTest {
    @Test
    void onlyAdminCanChangeInstanceApiOriginsEvenWithProjectWriteAccess() {
        var access = spy(new MenuAccess(mock(JdbcTemplate.class)));
        doReturn(List.of(
                new MenuAccess.Menu("settings_projects", "", "", 1, true, true, true, null, null),
                new MenuAccess.Menu("api", "", "", 2, true, true, true, null, null)))
                .when(access).menus("OPERATOR");
        String base = "/api/v1/projects/market/instances/dev/";
        assertTrue(access.allowed(base + "api-origins", "ADMIN", true));
        assertFalse(access.allowed(base + "api-origins", "OPERATOR", true));
        assertTrue(access.allowed(base + "api-origins", "OPERATOR", false));
        assertTrue(access.allowed(base + "api-requests", "OPERATOR", true));
    }

    @Test
    void asyncDispatchFlushesPreviewWithoutRecordingAnotherAudit() throws Exception {
        var db = mock(JdbcTemplate.class);
        var filter = new AccessAuditFilter(db, mock(PlatformTransactionManager.class));
        var request = new MockHttpServletRequest("POST", "/api/v1/api-checks/market/dev/report/run");
        request.setDispatcherType(DispatcherType.ASYNC);
        var response = new MockHttpServletResponse();

        filter.doFilter(request, new ContentCachingResponseWrapper(response),
                (req, res) -> res.getWriter().write("preview"));

        assertEquals("preview", response.getContentAsString());
        verifyNoInteractions(db);
    }
}
