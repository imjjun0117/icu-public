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
class RegistrationIntegrationTest {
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
    private static final String PASSWORD = "registration-test-password";
    private static final String SUBMISSION =
            "{\"username\":\"applicant\",\"name\":\"홍길동\",\"email\":\"test@example.com\",\"password\":\""
                    + PASSWORD
                    + "\"}";

    @BeforeEach
    void setup() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        db.update("delete from registration_requests");
        db.update("delete from user_project_access where username in ('applicant', 'operator')");
        db.update("delete from app_users where username in ('applicant', 'operator')");
        db.update(
                "insert into app_users (username,password_hash,role) values"
                    + " ('operator',?,'OPERATOR')",
                passwords.encode(PASSWORD));
        db.update(
                "insert into projects(project_id,display_name) values ('signup-test','가입 테스트') on"
                    + " conflict do nothing");
    }

    private MockHttpSession submit() throws Exception {
        var result =
                mvc.perform(
                                post("/api/v1/registrations")
                                        .with(csrf())
                                        .contentType("application/json")
                                        .content(SUBMISSION))
                        .andExpect(status().isCreated())
                        .andExpect(jsonPath("$.status").value("PENDING"))
                        .andExpect(jsonPath("$.password_hash").doesNotExist())
                        .andExpect(jsonPath("$.password").doesNotExist())
                        .andReturn();
        return (MockHttpSession) result.getRequest().getSession();
    }

    private long id() {
        return db.queryForObject(
                "select id from registration_requests where username='applicant'", Long.class);
    }

    @Test
    void pendingIsAnonymousAndStatusRequiresProofAndCsrf() throws Exception {
        mvc.perform(get("/signup"))
                .andExpect(status().isOk())
                .andExpect(
                        content()
                                .string(
                                        org.hamcrest.Matchers.containsString(
                                                "data-auth-page=\"signup\"")));
        mvc.perform(
                        post("/api/v1/registrations")
                                .contentType("application/json")
                                .content(SUBMISSION))
                .andExpect(status().isForbidden());
        var session = submit();
        assertEquals(
                0,
                db.queryForObject(
                        "select count(*) from app_users where username='applicant'",
                        Integer.class));
        assertTrue(
                passwords.matches(
                        PASSWORD,
                        db.queryForObject(
                                "select password_hash from registration_requests where"
                                    + " username='applicant'",
                                String.class)));
        mvc.perform(get("/api/v1/registrations/current")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/registrations/current").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("test@example.com"));
        mvc.perform(get("/api/v1/projects").session(session)).andExpect(status().isUnauthorized());
        mvc.perform(
                        post("/api/v1/registrations")
                                .with(csrf())
                                .contentType("application/json")
                                .content(SUBMISSION))
                .andExpect(status().isConflict());
        mvc.perform(
                        post("/api/v1/session/login")
                                .with(csrf())
                                .param("username", "applicant")
                                .param("password", "incorrect"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("AUTH_FAILED"));
        var login =
                mvc.perform(
                                post("/api/v1/session/login")
                                        .with(csrf())
                                        .param("username", "applicant")
                                        .param("password", PASSWORD))
                        .andExpect(status().isUnauthorized())
                        .andExpect(jsonPath("$.code").value("REGISTRATION_PENDING"))
                        .andReturn();
        mvc.perform(
                        get("/api/v1/registrations/current")
                                .session((MockHttpSession) login.getRequest().getSession()))
                .andExpect(status().isOk());
    }

    @Test
    void onlyAdminApprovesAndApprovalCreatesScopedAccountExactlyOnce() throws Exception {
        submit();
        String path = "/api/v1/settings/registrations/" + id() + "/approve";
        String assignment = "{\"role\":\"OPERATOR\",\"projectIds\":[\"signup-test\"]}";
        mvc.perform(get("/api/v1/settings/registrations").with(user("operator").roles("OPERATOR")))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post(path)
                                .with(user("operator").roles("OPERATOR"))
                                .with(csrf())
                                .contentType("application/json")
                                .content(assignment))
                .andExpect(status().isForbidden());
        for (String invalid :
                new String[] {
                    "{\"role\":\"ADMIN\",\"projectIds\":[\"signup-test\"]}",
                    "{\"role\":\"OPERATOR\",\"projectIds\":[]}",
                    "{\"role\":\"OPERATOR\",\"projectIds\":[\"missing\"]}"
                }) {
            mvc.perform(
                            post(path)
                                    .with(user("admin").roles("ADMIN"))
                                    .with(csrf())
                                    .contentType("application/json")
                                    .content(invalid))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(
                        post(path)
                                .with(user("admin").roles("ADMIN"))
                                .with(csrf())
                                .contentType("application/json")
                                .content(assignment))
                .andExpect(status().isNoContent());
        mvc.perform(
                        post(path)
                                .with(user("admin").roles("ADMIN"))
                                .with(csrf())
                                .contentType("application/json")
                                .content(assignment))
                .andExpect(status().isConflict());
        assertEquals(
                "OPERATOR",
                db.queryForObject(
                        "select role from app_users where username='applicant'", String.class));
        assertEquals(
                1,
                db.queryForObject(
                        "select count(*) from user_project_access where username='applicant' and"
                            + " project_id='signup-test'",
                        Integer.class));
        mvc.perform(
                        post("/api/v1/session/login")
                                .with(csrf())
                                .param("username", "applicant")
                                .param("password", PASSWORD))
                .andExpect(status().isFound());
        assertEquals(
                0,
                db.queryForObject(
                        "select count(*) from audit_log where entity_type='registration_requests'"
                            + " and (before_values::text like '%password%' or after_values::text"
                            + " like '%password%')",
                        Integer.class));
        assertTrue(
                db.queryForObject(
                                "select count(*) from audit_log where"
                                    + " entity_type='registration_requests' and actor='admin'",
                                Integer.class)
                        > 0);
    }

    @Test
    void rejectionRequiresReasonAndOwnerCanResubmitWithoutChangingIdentity() throws Exception {
        var session = submit();
        String reject = "/api/v1/settings/registrations/" + id() + "/reject";
        mvc.perform(
                        post(reject)
                                .with(user("admin").roles("ADMIN"))
                                .with(csrf())
                                .contentType("application/json")
                                .content("{\"reason\":\" \"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        post(reject)
                                .with(user("admin").roles("ADMIN"))
                                .with(csrf())
                                .contentType("application/json")
                                .content("{\"reason\":\"소속 확인 필요\"}"))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/registrations/current").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rejectionReason").value("소속 확인 필요"));
        mvc.perform(
                        put("/api/v1/registrations/current")
                                .with(csrf())
                                .contentType("application/json")
                                .content(SUBMISSION))
                .andExpect(status().isUnauthorized());
        mvc.perform(
                        put("/api/v1/registrations/current")
                                .session(session)
                                .with(csrf())
                                .contentType("application/json")
                                .content(SUBMISSION.replace("applicant", "someoneelse")))
                .andExpect(status().isConflict());
        mvc.perform(
                        put("/api/v1/registrations/current")
                                .session(session)
                                .with(csrf())
                                .contentType("application/json")
                                .content(SUBMISSION))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andExpect(jsonPath("$.rejectionReason").isEmpty());
        mvc.perform(
                        put("/api/v1/registrations/current")
                                .session(session)
                                .with(csrf())
                                .contentType("application/json")
                                .content(SUBMISSION))
                .andExpect(status().isConflict());
        assertEquals(
                0,
                db.queryForObject(
                        "select count(*) from app_users where username='applicant'",
                        Integer.class));
    }
}
