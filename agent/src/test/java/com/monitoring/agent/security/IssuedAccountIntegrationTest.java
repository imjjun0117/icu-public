package com.monitoring.agent.security;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.Base64;

@Testcontainers
@SpringBootTest(
        properties = {
            "HERMES_ADMIN_USERNAME=admin",
            "HERMES_ADMIN_PASSWORD_HASH=$2a$10$abcdefghijklmnopqrstuu12345678901234567890123456789012",
            "spring.profiles.active=e2e",
            "hermes.sample-fixtures.enabled=false",
            "hermes.agent-allowed-cidrs=127.0.0.1/32",
            "hermes.agent-allowlist-file="
        })
class IssuedAccountIntegrationTest {
    @Container
    static final PostgreSQLContainer<?> postgres =
            new PostgreSQLContainer<>("postgres:17.11-bookworm");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", postgres::getJdbcUrl);
        properties.add("spring.datasource.username", postgres::getUsername);
        properties.add("spring.datasource.password", postgres::getPassword);
        properties.add("hermes.master-key", () -> Base64.getEncoder().encodeToString(new byte[32]));
    }

    @Autowired JdbcTemplate db;
    @Autowired WebApplicationContext context;
    @Autowired PasswordEncoder passwords;
    MockMvc mvc;
    private static final String USER = """
            {"username":"issued","name":"Test User","email":"test@example.org",
             "role":"OPERATOR","enabled":true,"projectIds":[]}
            """;

    @BeforeEach
    void setup() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        db.update("delete from app_users where username='issued'");
    }

    private String issue(String path) throws Exception {
        var result = mvc.perform(post(path).with(user("admin").roles("ADMIN")).with(csrf())
                        .contentType("application/json").content(USER))
                .andExpect(status().is2xxSuccessful()).andExpect(jsonPath("$.temporaryPassword").isNotEmpty())
                .andReturn();
        return new tools.jackson.databind.ObjectMapper().readTree(result.getResponse().getContentAsString())
                .get("temporaryPassword").asString();
    }

    private MockHttpSession login(String password, String target) throws Exception {
        var result = mvc.perform(post("/api/v1/session/login").with(csrf())
                        .param("username","issued").param("password",password))
                .andExpect(redirectedUrl(target)).andReturn();
        return (MockHttpSession) result.getRequest().getSession(false);
    }

    @Test
    void onlyAdminCanIssueAndNoPublicRegistration() throws Exception {
        mvc.perform(post("/api/v1/registrations").with(csrf()).contentType("application/json").content(USER))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/settings/users").with(csrf()).contentType("application/json").content(USER))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/settings/users").with(user("admin")).with(csrf())
                .contentType("application/json").content(USER.replace("test@example.org","invalid")))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/settings/users/admin/reset-password").with(user("admin")).with(csrf()))
                .andExpect(status().isBadRequest());
    }

    @Test
    void profileAndSuspensionAreIndependentOfPassword() throws Exception {
        String temporary = issue("/api/v1/settings/users");
        mvc.perform(post("/api/v1/settings/users").with(user("admin")).with(csrf())
                        .contentType("application/json").content(USER))
                .andExpect(status().isConflict());
        mvc.perform(put("/api/v1/settings/users/issued").with(user("admin")).with(csrf())
                        .contentType("application/json").content(USER.replace("Test User","Changed").replace("true","false")))
                .andExpect(status().isNoContent());
        assertEquals("Changed", db.queryForObject("select name from app_users where username='issued'", String.class));
        mvc.perform(post("/api/v1/session/login").with(csrf()).param("username","issued").param("password",temporary))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/settings/users/issued/reset-password").with(user("admin")).with(csrf()))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/v1/settings/users/issued").with(user("admin")).with(csrf())
                        .contentType("application/json").content(USER))
                .andExpect(status().isNoContent());
        login(temporary, "/password-change");
    }

    @Test
    void temporarySessionCannotAccessApiAndResetRevokesBothKindsOfSession() throws Exception {
        String first = issue("/api/v1/settings/users");
        String hash = db.queryForObject("select password_hash from app_users where username='issued'", String.class);
        assertTrue(passwords.matches(first,hash));
        for (String path : new String[]{"/api/v1/settings/users","/api/v1/settings/audit"}) {
            String body = mvc.perform(get(path).with(user("admin"))).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            assertFalse(body.contains(first));
            assertFalse(body.contains(hash));
        }
        MockHttpSession pending = login(first,"/password-change");
        mvc.perform(get("/api/v1/session/me").session(pending)).andExpect(status().isUnauthorized());
        mvc.perform(get("/password-change").session(pending)).andExpect(status().isOk());
        String second = issue("/api/v1/settings/users/issued/reset-password");
        String password = "a-new-password-1234";
        mvc.perform(post("/password-change").session(pending).with(csrf())
                .param("password",password).param("confirm",password)).andExpect(redirectedUrl("/login?error"));
        MockHttpSession current = login(second,"/password-change");
        mvc.perform(post("/password-change").session(current).with(csrf())
                .param("password",second).param("confirm",second)).andExpect(redirectedUrl("/password-change?error"));
        mvc.perform(post("/password-change").session(current).with(csrf())
                .param("password",password).param("confirm",password)).andExpect(redirectedUrl("/login?changed"));
        MockHttpSession normal = login(password,"/");
        mvc.perform(get("/api/v1/session/me").session(normal)).andExpect(status().isOk());
        String last = issue("/api/v1/settings/users/issued/reset-password");
        mvc.perform(get("/api/v1/session/me").session(normal)).andExpect(status().isUnauthorized());
        assertSingleUseAfterDelay(last);
    }

    @Test
    void newTemporaryPasswordOnlyWorksOnceRegardlessOfAge() throws Exception {
        String temporary = issue("/api/v1/settings/users");
        mvc.perform(post("/api/v1/session/login").with(csrf())
                        .param("username","issued").param("password","wrong"))
                .andExpect(status().isUnauthorized());
        assertSingleUseAfterDelay(temporary);
    }

    private void assertSingleUseAfterDelay(String last) throws Exception {
        db.update("update app_users set created_at=now()-interval '30 days',"
                + " updated_at=now()-interval '30 days' where username='issued'");
        MockHttpSession pending = login(last, "/password-change");
        mvc.perform(post("/api/v1/session/login").with(csrf())
                        .param("username","issued").param("password",last))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/password-change").session(pending).with(csrf())
                        .param("password","replacement-password").param("confirm","replacement-password"))
                .andExpect(redirectedUrl("/login?changed"));
        mvc.perform(post("/api/v1/session/login").with(csrf()).param("username","issued").param("password",last))
                .andExpect(status().isUnauthorized());
    }
}
