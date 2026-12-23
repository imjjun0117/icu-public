package com.monitoring.agent.check;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.monitoring.agent.security.MenuAccess;
import com.monitoring.agent.security.TokenCipher;
import com.monitoring.agent.transport.CollectorTransportHub;
import java.util.List;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.ObjectMapper;

@Testcontainers
class ManagedApiPostgresTest {
    @Container static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:17.11-bookworm");

    @Test
    void scopedCredentialTestDoesNotCreateHistoryAndDeleteStopsSchedules() throws Exception {
        var data = new DriverManagerDataSource(postgres.getJdbcUrl(),postgres.getUsername(),postgres.getPassword());
        Flyway.configure().dataSource(data).locations("classpath:db/migration").load().migrate();
        var db=new JdbcTemplate(data);
        db.update("insert into projects(project_id,display_name) values('market','Market')");
        db.update("""
                insert into instances(project_id,instance_id,display_name,agent_base_url,
                token_ciphertext,token_iv,api_checks_enabled,transport_mode)
                values('market','a','A','https://app.example.com',decode('00','hex'),decode('00','hex'),true,'WSS')
                """);
        var json=new ObjectMapper();
        var hub=mock(CollectorTransportHub.class);
        var service=new ManagedApiService(db,json,new TokenCipher(java.util.Base64.getEncoder().encodeToString(new byte[32])),hub);
        var api = json.readValue("""
                {"id":"","revision":0,"method":"GET","name":"조회","url":"https://api.example.com/data",
                 "params":[],"headers":[],"auth":"BEARER","authKey":"","secret":"test-token",
                 "body":"","confirmed":false,"code":200,"kind":"NONE","path":"","operator":"=",
                 "expected":"","timeout":5,"store":"NEVER","automatic":true,"minutes":10}
                """,ApiRequestDefinition.class);
        assertThrows(IllegalArgumentException.class,()->service.execute("market","a",api,true));
        verifyNoInteractions(hub);
        service.origins("market","a",List.of("https://api.example.com"));
        var saved=service.save("market","a",api);
        assertFalse(saved.has("secret"));
        String id=saved.path("id").asString();
        var loaded=service.list("market","a").getFirst();
        assertFalse(loaded.toString().contains("test-token"));
        var registered=json.treeToValue(loaded,ApiRequestDefinition.class);
        when(hub.runApi(eq("market"),eq("a"),any())).thenAnswer(invocation->{
            tools.jackson.databind.JsonNode cmd=invocation.getArgument(2);
            assertEquals("Bearer test-token",cmd.path("headers").path("Authorization").asString());
            return json.readTree("""
                    {"duration_ms":18,"status_code":200,"valid":true,"response_body":"test-token"}
                    """);
        });
        var result=service.execute("market","a",registered,true);
        assertEquals("UP",result.path("status").asString());
        assertEquals("***",result.path("http").path("response_body").asString());
        assertEquals(0,db.queryForObject("select count(*) from check_results_latest",Integer.class));
        assertFalse(service.execute("market","a",registered,false).path("http").has("response_body"));
        var signed=(tools.jackson.databind.node.ObjectNode)json.valueToTree(api);
        signed.put("auth","SIGNED");
        signed.putObject("tokenRequest").put("url","https://api.example.com/token")
                .put("body","{}").put("signingText","{{timestamp}}:{{body}}")
                .put("authorization","HMAC {{signature}}").put("path","$.access_token");
        var signedApi=json.treeToValue(signed,ApiRequestDefinition.class);
        reset(hub);
        when(hub.runApi(eq("market"),eq("a"),any())).thenAnswer(invocation->{
            tools.jackson.databind.JsonNode cmd=invocation.getArgument(2);
            String authorization=cmd.path("headers").path("Authorization").asString();
            if (cmd.has("tokenRequest")) {
                assertTrue(authorization.startsWith("HMAC "));
                assertFalse(cmd.toString().contains("test-token"));
                return json.createObjectNode().put("status_code",200).put("token","issued-token");
            }
            assertEquals("Bearer issued-token",authorization);
            return json.createObjectNode().put("status_code",200).put("valid",true).put("response_body","issued-token");
        });
        assertEquals("***",service.execute("market","a",signedApi,true).path("http").path("response_body").asString());
        verify(hub,times(2)).runApi(eq("market"),eq("a"),any());
        var calls=mock(CheckRunService.class);
        var scheduler=new ApiCheckScheduler(db,calls,86400000L);
        scheduler.runChecks();
        verify(calls).submitAutomatic("market","a",id);
        var updated=service.save("market","a",registered);
        assertThrows(IllegalArgumentException.class,()->service.save("market","a",registered));
        service.delete("market","a",id,updated.path("revision").asInt());
        assertTrue(service.list("market","a").isEmpty());
        scheduler.runChecks();
        verifyNoMoreInteractions(calls);
        var access=new MenuAccess(db);
        String path="/api/v1/projects/market/instances/a/";
        assertFalse(access.allowed(path+"api-requests/test","OPERATOR",true));
        db.update("update role_menu_permissions set can_read=true,can_write=true where role='OPERATOR' and menu_id='settings_apis'");
        assertTrue(access.allowed(path+"api-requests/test","OPERATOR",true));
        assertFalse(access.allowed(path+"api-origins","OPERATOR",true));
    }
}
