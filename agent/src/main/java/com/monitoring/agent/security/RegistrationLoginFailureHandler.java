package com.monitoring.agent.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Locale;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;

// 비밀번호가 일치하는 미승인 신청자에게만 상태 확인 경로 안내
final class RegistrationLoginFailureHandler implements AuthenticationFailureHandler {
    private final RegistrationService registrations;

    RegistrationLoginFailureHandler(RegistrationService registrations) {
        this.registrations = registrations;
    }

    @Override
    public void onAuthenticationFailure(
            HttpServletRequest request,
            HttpServletResponse response,
            AuthenticationException error) throws IOException {
        String registration = registrations.proveFailedLogin(request);
        String accept = request.getHeader("Accept");
        if (accept != null && accept.contains("text/html")) {
            response.setStatus(HttpServletResponse.SC_FOUND);
            response.setHeader(
                    "Location",
                    registration == null ? "/login?error"
                            : "/login?registration=" + registration.toLowerCase(Locale.ROOT));
            return;
        }
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType("application/json");
        String code = registration == null ? "AUTH_FAILED" : "REGISTRATION_" + registration;
        response.getWriter().write("{\"code\":\"" + code + "\"}");
    }
}
