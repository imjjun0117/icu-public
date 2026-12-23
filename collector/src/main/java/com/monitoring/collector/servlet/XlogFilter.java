package com.monitoring.collector.servlet;

import com.monitoring.collector.CollectorConnection;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.servlet.AsyncEvent;
import javax.servlet.AsyncListener;
import javax.servlet.Filter;
import javax.servlet.FilterChain;
import javax.servlet.FilterConfig;
import javax.servlet.ServletContext;
import javax.servlet.ServletException;
import javax.servlet.ServletRequest;
import javax.servlet.ServletResponse;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

// 연결 중 사용 설정된 요청 요약만 기록하고 본문·쿼리·헤더는 수집하지 않음
public final class XlogFilter implements Filter {
    private ServletContext context;

    public void init(FilterConfig config) {
        context = config.getServletContext();
    }

    public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)
            throws IOException, ServletException {
        Object configured = context.getAttribute(CollectorConnection.CONTEXT_KEY);
        if (!(configured instanceof CollectorConnection)
                || !(request instanceof HttpServletRequest)) {
            chain.doFilter(request, response);
            return;
        }
        final CollectorConnection connection = (CollectorConnection) configured;
        final HttpServletRequest http = (HttpServletRequest) request;
        final String path = http.getRequestURI();
        // 프록시 헤더를 직접 신뢰하지 않고 WAS가 확인한 주소만 사용
        final String clientIp = http.getRemoteAddr();
        boolean blocked = connection.isIpBlocked(clientIp) && !"/monitor/v1".equals(http.getServletPath());
        if (!connection.isXlogEnabled() || path.startsWith(http.getContextPath() + "/monitor/")) {
            if (blocked) {
                ((HttpServletResponse) response).setStatus(403);
            } else {
                chain.doFilter(request, response);
            }
            return;
        }
        final long generation = connection.xlogGeneration();
        final long startedAt = System.currentTimeMillis();
        final long startedNanos = System.nanoTime();
        final String recordedPath = path.length() > 512 ? path.substring(0, 512) : path;
        final AtomicBoolean recorded = new AtomicBoolean();
        final HttpServletResponse status = (HttpServletResponse) response;
        final String method = http.getMethod();
        final XlogRequestListener.Completion finish =
                new XlogRequestListener.Completion() {
                    public void record(boolean failed) {
                        if (!recorded.compareAndSet(false, true)) {
                            return;
                        }
                        int code = failed ? 500 : status.getStatus();
                        if (connection.excludeXlog(path, code)) {
                            return;
                        }
                        Map<String, Object> value = new LinkedHashMap<String, Object>();
                        value.put("started_at", Long.valueOf(startedAt));
                        value.put(
                                "duration_ms",
                                Long.valueOf(
                                        Math.max(0, System.nanoTime() - startedNanos) / 1000000L));
                        value.put("method", method);
                        value.put("path", recordedPath);
                        if (clientIp != null && clientIp.length() > 0) {
                            value.put("client_ip", clientIp);
                        }
                        value.put("status", Integer.valueOf(code));
                        connection.record(generation, value);
                    }
                };
        boolean returned = false;
        try {
            if (blocked) {
                status.setStatus(403);
            } else {
                chain.doFilter(request, status);
            }
            returned = true;
        } finally {
            if (request.isAsyncStarted()) {
                final boolean failed = !returned;
                final AsyncListener listener =
                        new AsyncListener() {
                            public void onComplete(AsyncEvent event) {
                                finish.record(failed);
                            }

                            public void onTimeout(AsyncEvent event) {
                                // 타임아웃 처리 후 완료 콜백에서 최종 HTTP 상태 조회
                            }

                            public void onError(AsyncEvent event) {
                                // 오류 페이지·비동기 재처리 완료 후 중복 없이 기록
                            }

                            public void onStartAsync(AsyncEvent event) {
                                event.getAsyncContext().addListener(this);
                            }
                        };
                try {
                    request.getAsyncContext().addListener(listener);
                } catch (IllegalStateException alreadyCompleted) {
                    finish.record(failed);
                }
            } else if (!XlogRequestListener.defer(request, finish)) {
                finish.record(!returned);
            }
        }
    }

    public void destroy() {}
}
