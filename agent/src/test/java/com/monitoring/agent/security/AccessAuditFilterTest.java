package com.monitoring.agent.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import jakarta.servlet.DispatcherType;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.util.ContentCachingResponseWrapper;

class AccessAuditFilterTest {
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
