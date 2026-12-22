package com.monitoring.agent.security;

import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;

// 로그인·세션·API 접근 보안 설정
@Configuration
public class SecurityConfig {
    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    // 인증에 사용한 비밀번호와 동일한 시점의 버전으로 세션을 제한한다.
    private static final class Account extends User {
        final long version;
        final boolean temporary;

        Account(java.sql.ResultSet row) throws java.sql.SQLException {
            super(row.getString("username"), row.getString("password_hash"), row.getBoolean("enabled"),
                    true, true, true,
                    List.of(new SimpleGrantedAuthority("ROLE_" + row.getString("base_role"))));
            version = row.getLong("security_version");
            temporary = row.getBoolean("temporary");
        }
    }

    @Bean
    UserDetailsService users(JdbcTemplate db) {
        return username -> {
            try {
                return db.queryForObject("""
                        select u.username,u.password_hash,r.base_role,u.security_version,
                               u.password_state='TEMPORARY' as temporary,
                               u.enabled and r.enabled and u.password_state<>'CHANGING' as enabled
                        from app_users u join app_roles r on r.role_id=u.role where u.username=?
                        """, (row, index) -> new Account(row), username);
            } catch (EmptyResultDataAccessException missing) {
                throw new UsernameNotFoundException("AUTH_FAILED");
            }
        };
    }

    private static void loginFailed(HttpServletResponse response) {
        response.setStatus(HttpServletResponse.SC_FOUND);
        response.setHeader("Location", "/login?error");
    }

    // 동시 로그인 중 한 세션만 새 비밀번호를 설정할 수 있다.
    private static boolean claimTemporaryPassword(JdbcTemplate db, Account account) {
        return db.update("""
                update app_users set password_state='CHANGING'
                where username=? and security_version=? and enabled and password_state='TEMPORARY'
                """, account.getUsername(), account.version) == 1;
    }

    @Bean
    TokenCipher tokenCipher(
            @org.springframework.beans.factory.annotation.Value("${hermes.master-key}")
                    String key) {
        return new TokenCipher(key);
    }

    @Bean
    SecurityFilterChain chain(
            HttpSecurity http,
            JdbcTemplate db,
            PlatformTransactionManager transactions,
            @Value("${hermes.external-https:false}") boolean externalHttps)
            throws Exception {
        CookieCsrfTokenRepository csrf = CookieCsrfTokenRepository.withHttpOnlyFalse();
        csrf.setCookieCustomizer(cookie -> cookie.secure(externalHttps).sameSite("Lax"));
        http.authorizeHttpRequests(
                        auth ->
                                auth.requestMatchers(
                                                "/login",
                                                "/password-change",
                                                "/collector/connect",
                                                "/actuator/health",
                                                "/assets/**",
                                                "/index.html",
                                                "/monitoring.svg")
                                        .permitAll()
                                        .anyRequest()
                                        .authenticated())
                .csrf(config -> config.csrfTokenRepository(csrf))
                .formLogin(
                        form ->
                                form.loginPage("/login")
                                        .loginProcessingUrl("/api/v1/session/login")
                                        .successHandler(
                                                (request, response, authentication) -> {
                                                    Account account = (Account) authentication.getPrincipal();
                                                    if (account.temporary) {
                                                        // 임시 비밀번호로는 인증 세션을 유지하지 않는다.
                                                        SecurityContextHolder.clearContext();
                                                        request.getSession().invalidate();
                                                        if (!claimTemporaryPassword(db, account)) {
                                                            loginFailed(response);
                                                            return;
                                                        }
                                                        var pending = request.getSession(true);
                                                        pending.setAttribute("changeUser", account.getUsername());
                                                        pending.setAttribute("changeVersion", account.version);
                                                        response.sendRedirect("/password-change");
                                                        return;
                                                    }
                                                    var session = request.getSession();
                                                    session.removeAttribute("changeUser");
                                                    session.removeAttribute("changeVersion");
                                                    session.setAttribute("hermes.securityVersion", account.version);
                                                    response.sendRedirect("/");
                                                })
                                        .failureHandler((request, response, error) -> {
                                            String accept = request.getHeader("Accept");
                                            if (accept != null && accept.contains("text/html")) {
                                                loginFailed(response);
                                            } else {
                                                response.setStatus(401);
                                                response.setContentType("application/json");
                                                response.getWriter().write("{\"code\":\"AUTH_FAILED\"}");
                                            }
                                        }))
                .exceptionHandling(
                        errors ->
                                errors.defaultAuthenticationEntryPointFor(
                                                (request, response, error) -> {
                                                    response.setStatus(401);
                                                    response.setContentType("application/json");
                                                    response.getWriter()
                                                            .write("{\"code\":\"UNAUTHORIZED\"}");
                                                },
                                                request ->
                                                        request.getRequestURI().startsWith("/api/"))
                                        .accessDeniedHandler(
                                                (request, response, error) -> {
                                                    response.setStatus(403);
                                                    response.setContentType("application/json");
                                                    response.getWriter()
                                                            .write("{\"code\":\"FORBIDDEN\"}");
                                                }))
                .logout(
                        logout ->
                                logout.logoutUrl("/api/v1/session/logout")
                                        .logoutSuccessHandler(
                                                (request, response, authentication) ->
                                                        response.setStatus(204)))
                .addFilterBefore(new AccessAuditFilter(db, transactions), AuthorizationFilter.class)
                .addFilterBefore(
                        new RelativeLoginRedirectFilter(),
                        UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }
}
