package com.monitoring.agent.security;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.core.io.ClassPathResource;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.stereotype.Controller;
import org.springframework.util.StreamUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ResponseBody;
import org.springframework.web.util.HtmlUtils;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

// 로그인 화면 요청 처리
@Controller
public class LoginPageController {
    private final String template;

    public LoginPageController() throws IOException {
        try (var input = new ClassPathResource("login-page.html").getInputStream()) {
            template = StreamUtils.copyToString(input, StandardCharsets.UTF_8);
        }
    }

    @GetMapping(
            value = {"/login", "/signup", "/signup/status"},
            produces = "text/html;charset=UTF-8")
    @ResponseBody
    String login(HttpServletRequest request) {
        CsrfToken csrf = (CsrfToken) request.getAttribute(CsrfToken.class.getName());
        if (csrf == null) {
            csrf = (CsrfToken) request.getAttribute("_csrf");
        }
        String token = csrf == null ? "" : HtmlUtils.htmlEscape(csrf.getToken());
        // 오류 값은 반영하지 않고 존재 여부만 고정된 표시 신호로 전달
        String error = request.getParameter("error") == null ? "false" : "true";
        String errorNotice =
                "true".equals(error)
                        ? "<p class=\"login-error\" role=\"alert\">아이디 또는 비밀번호를 확인해 주세요.</p>"
                        : "";
        String page = request.getRequestURI().equals("/signup")
                ? "signup" : request.getRequestURI().equals("/signup/status") ? "status" : "login";
        String content = template;
        if (!"login".equals(page)) {
            // 공개 신청 화면에서 로그인 기본 폼이 순간적으로 노출되지 않도록 대체
            content =
                    content.replaceFirst(
                            "(?s)<form method=\"post\".*?</form>",
                            "<h1 id=\"login-title\">회원가입</h1><noscript><p>회원가입은 JavaScript를 켜고"
                                + " 이용해주세요.</p><a href=\"/login\">로그인으로</a></noscript>");
        }
        return content.replace("{{AUTH_PAGE}}", page)
                .replace("{{PANEL_CLASS}}", "login".equals(page) ? "" : "auth-panel--" + page)
                .replace("{{CSRF_TOKEN}}", token)
                .replace("{{LOGIN_ERROR}}", error)
                .replace("{{ERROR}}", errorNotice);
    }
}
