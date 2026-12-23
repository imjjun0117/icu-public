package com.monitoring.collector.servlet;

import javax.servlet.ServletRequest;
import javax.servlet.ServletRequestEvent;
import javax.servlet.ServletRequestListener;

// Tomcat은 REQUEST 필터가 반환한 뒤에도 오류 페이지에서 응답 상태를 변경할 수 있다.
public final class XlogRequestListener implements ServletRequestListener {
    private static final String KEY = XlogRequestListener.class.getName();

    interface Completion {
        void record(boolean failed);
    }

    public void requestInitialized(ServletRequestEvent event) {
        event.getServletRequest().setAttribute(KEY, this);
    }

    static boolean defer(ServletRequest request, Completion completion) {
        // web-fragment 스캔이 꺼져 있으면 기존 필터에서 바로 기록한다.
        if (!(request.getAttribute(KEY) instanceof XlogRequestListener)) {
            return false;
        }
        request.setAttribute(KEY, completion);
        return true;
    }

    public void requestDestroyed(ServletRequestEvent event) {
        ServletRequest request = event.getServletRequest();
        Object pending = request.getAttribute(KEY);
        request.removeAttribute(KEY);
        if (pending instanceof Completion) {
            ((Completion) pending).record(false);
        }
    }
}
