package com.monitoring.agent.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;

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

    private final JdbcTemplate db;
    private final PasswordEncoder passwords;

    public LoginPageController(JdbcTemplate db, PasswordEncoder passwords) throws IOException {
        this.db = db;
        this.passwords = passwords;
        try (var input = new ClassPathResource("login-page.html").getInputStream()) {
            template = StreamUtils.copyToString(input, StandardCharsets.UTF_8);
        }
    }

    @GetMapping(value = "/password-change", produces = "text/html;charset=UTF-8")
    @ResponseBody
    String changePage(HttpServletRequest request, HttpServletResponse response) throws IOException {
        var session = request.getSession(false);
        if (session == null || session.getAttribute("changeUser") == null) {
            response.sendRedirect("/login");
            return "";
        }
        return login(request);
    }

    @PostMapping("/password-change")
    String change(HttpServletRequest request, @RequestParam("password") String password,
            @RequestParam("confirm") String confirm) {
        var session = request.getSession(false);
        if (session == null || !(session.getAttribute("changeUser") instanceof String username)
                || !(session.getAttribute("changeVersion") instanceof Long version)) {
            return "redirect:/login";
        }
        if (!password.equals(confirm) || password.isBlank() || password.length() < 12
                || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            return "redirect:/password-change?error";
        }
        String hash = db.queryForObject("select password_hash from app_users where username=?",
                String.class, username);
        if (passwords.matches(password, hash)) {
            return "redirect:/password-change?error";
        }
        int changed = db.update("""
                update app_users u set password_hash=?,password_state='PERMANENT',
                    security_version=security_version+1,updated_at=now()
                where username=? and security_version=? and password_state='CHANGING'
                    and enabled and exists(select 1 from app_roles r where r.role_id=u.role and r.enabled)
                """, passwords.encode(password), username, version);
        session.invalidate();
        return changed == 1 ? "redirect:/login?changed" : "redirect:/login?error";
    }

    @GetMapping(value = "/login", produces = "text/html;charset=UTF-8")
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
        boolean change = "/password-change".equals(request.getRequestURI());
        String content = template;
        if (change) {
            content = template.replace("/api/v1/session/login", "/password-change")
                    .replace("로그인", "비밀번호 변경")
                    .replaceFirst("(?s)<div class=\"native-login-fields\">.*?</div>", """
                            <div class="native-login-fields">
                              <label for="password">새 비밀번호</label>
                              <input id="password" name="password" type="password" autocomplete="new-password"
                                  placeholder="12자 이상, 최대 72바이트" minlength="12" required autofocus>
                              <label for="confirm">새 비밀번호 확인</label>
                              <input id="confirm" name="confirm" type="password" autocomplete="new-password" required>
                              <button type="submit">비밀번호 변경</button>
                            </div>""");
            errorNotice = errorNotice.replace("아이디 또는 비밀번호를 확인해 주세요.",
                    "임시 비밀번호와 다른 새 비밀번호를 두 칸에 동일하게 입력하세요.");
        }
        return content.replace("{{AUTH_PAGE}}", "login")
                .replace("{{PANEL_CLASS}}", "")
                .replace("{{CSRF_TOKEN}}", token)
                .replace("{{LOGIN_ERROR}}", error)
                .replace("{{ERROR}}", errorNotice);
    }
}
