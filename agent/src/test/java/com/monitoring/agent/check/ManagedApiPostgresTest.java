package com.monitoring.agent.check;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.monitoring.agent.metric.ThresholdResolver;
import com.monitoring.agent.security.MenuAccess;
import com.monitoring.agent.security.TokenCipher;
import com.monitoring.agent.transport.CollectorTransportHub;
import java.util.List;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.ObjectMapper;

@Testcontainers
class ManagedApiPostgresTest {
    @Container static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:17.11-bookworm");

    @Test
    void responseConditionsUseOneBodyAndMaskBeforeRetention() {
        var conditions = java.util.List.of(new ResponseAssertion("JSON","$.rows.length",">=","1"),
                new ResponseAssertion("JSON","$.rows.0.id","EXISTS",""),
                new ResponseAssertion("JSON","$.ok","=","true"));
        assertEquals(java.util.List.of(true,true,false),ResponseAssertion.evaluate(conditions,
                "{\"rows\":[{\"id\":1}],\"ok\":false}",new ObjectMapper()));
        assertEquals("{\"access_token\":\"***\"}",ResponseAssertion.mask("{\"access_token\":\"abc\"}"));
    }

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
        var payload=(tools.jackson.databind.node.ObjectNode)json.valueToTree(api);
        payload.put("codes","200-400,402,404-499").put("auth","QUERY").put("authKey","accessKey");
        var range=json.treeToValue(payload,ApiRequestDefinition.class);
        assertTrue(range.accepts(301) && range.accepts(402) && range.accepts(499));
        assertFalse(range.accepts(401) || range.accepts(403) || range.accepts(500));
        var allowed=java.util.Set.of("https://api.example.com");
        assertTrue(range.command(json,allowed,"a+b").path("url").asString().endsWith("?accessKey=a%2Bb"));
        payload.put("codes","400-200");
        assertThrows(IllegalArgumentException.class,()->json.treeToValue(payload,ApiRequestDefinition.class).accepts(200));
        payload.put("codes","200").put("method","POST").put("confirmed",true).put("auth","FORM").put("body","id=1");
        payload.putArray("headers").addObject().put("key","Content-Type").put("value","application/x-www-form-urlencoded").put("enabled",true);
        assertEquals("id=1&accessKey=a%2Bb",json.treeToValue(payload,ApiRequestDefinition.class).command(json,allowed,"a+b").path("body").asString());
        payload.put("body","id={{itemId}}");
        assertThrows(IllegalArgumentException.class,()->service.execute("market","a",json.treeToValue(payload,ApiRequestDefinition.class),true));
        verifyNoInteractions(hub);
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
        var sdk=(tools.jackson.databind.node.ObjectNode)json.valueToTree(api);
        sdk.remove("secret");
        sdk.put("auth","NONE").put("method","SDK").put("id","balance").put("revision",1)
                .put("url","Balance").put("automatic",false);
        db.update("""
                insert into check_definitions(project_id,instance_id,check_id,name,category,direction,
                    discovered_at,last_seen_at,monitoring_enabled,automatic_enabled,api_request,api_revision)
                values('market','a','balance','Balance','API','EXTERNAL',now(),now(),true,false,?::jsonb,1)
                """,sdk.toString());
        var sdkDefinition=json.treeToValue(sdk,ApiRequestDefinition.class);
        assertThrows(IllegalArgumentException.class,()->service.execute("market","a",sdkDefinition,true));
        var edited=service.save("market","a",sdkDefinition);
        assertEquals("SDK",edited.path("method").asString());
        assertThrows(IllegalArgumentException.class,()->service.delete("market","a","balance",2));
        var calls=mock(CheckRunService.class);
        var scheduler=new ApiCheckScheduler(db,calls,86400000L);
        scheduler.runChecks();
        verify(calls).submitAutomatic("market","a",id);
        var updated=service.save("market","a",registered);
        assertThrows(IllegalArgumentException.class,()->service.save("market","a",registered));
        db.update("insert into incident_target_rules(project_id,instance_id,check_id,enabled,failures) values('market','a',?,true,1)",id);
        service.delete("market","a",id,updated.path("revision").asInt());
        assertFalse(db.queryForObject("select enabled from incident_target_rules where check_id=?",Boolean.class,id));
        assertEquals(1,service.list("market","a").size());
        db.update("""
            update instances set collector_checks='[{"check_id":"custom","name":"Batch","category":"INTERNAL"}]'::jsonb
            where project_id='market' and instance_id='a'
            """);
        assertEquals("custom", service.available("market","a").getFirst().get("id"));
        var candidate = sdk.deepCopy().put("id","").put("revision",0).put("url","unknown");
        assertThrows(IllegalArgumentException.class, () -> service.save("market","a",json.treeToValue(candidate,ApiRequestDefinition.class)));
        candidate.put("url","custom");
        var custom=json.treeToValue(candidate,ApiRequestDefinition.class);
        assertEquals("custom",service.save("market","a",custom).path("id").asString());
        assertTrue(service.available("market","a").isEmpty());
        assertThrows(IllegalArgumentException.class, () -> service.save("market","a",custom));
        assertThrows(IllegalArgumentException.class,()->service.delete("market","a","custom",1));
        var local = json.treeToValue(candidate.put("method","FILE").put("url","/logs/app.log").put("expected","10"),ApiRequestDefinition.class);
        assertEquals("FILE",service.save("market","a",local).path("method").asString());
        assertEquals(2,db.queryForObject("select count(*) from check_definitions where category='INTERNAL' and enabled",Integer.class));
        scheduler.runChecks();
        verifyNoMoreInteractions(calls);

        var template=(tools.jackson.databind.node.ObjectNode)json.valueToTree(api);
        template.put("auth","KEY").put("authKey","x-auth-key").put("automatic",false)
                .put("url","https://api.example.com/reports/{{reportId}}");
        var draft=service.save("market","a",json.treeToValue(template,ApiRequestDefinition.class));
        draft.put("url","https://api.example.com/reports/sample-001");
        var lookup=json.treeToValue(draft,ApiRequestDefinition.class);
        reset(hub);
        when(hub.runApi(eq("market"),eq("a"),any())).thenAnswer(invocation->{
            tools.jackson.databind.JsonNode cmd=invocation.getArgument(2);
            assertEquals("test-token",cmd.path("headers").path("x-auth-key").asString());
            return json.createObjectNode().put("status_code",200).put("valid",true);
        });
        assertEquals("UP",service.execute("market","a",lookup,true).path("status").asString());
        var persisted=service.save("market","a",lookup);
        assertFalse(persisted.has("secret"));
        persisted.put("url","https://api.example.com/reports/sample-002?format=json");
        assertEquals("UP",service.execute("market","a",json.treeToValue(persisted,ApiRequestDefinition.class),true).path("status").asString());
        for (var change : List.of(persisted.deepCopy().put("url","https://api.example.com.other.org/reports/1"),
                persisted.deepCopy().put("url","https://api.example.com:8443/reports/1"),
                persisted.deepCopy().put("authKey","other-header"))) {
            assertEquals("SECRET_REQUIRED",assertThrows(IllegalArgumentException.class,
                    ()->service.save("market","a",json.treeToValue(change,ApiRequestDefinition.class))).getMessage());
        }

        var store=new CheckResultStore(db,new TransactionTemplate(new DataSourceTransactionManager(data)),new ThresholdResolver(db));
        var runs=new CheckRunService(db,mock(TokenCipher.class),store,json,"127.0.0.1/32",1,1,0,1);
        ReflectionTestUtils.setField(runs,"managed",service);
        try {
            var mvc=MockMvcBuilders.standaloneSetup(new CheckActionsController(db,runs)).build();
            reset(hub);
            when(hub.runApi(eq("market"),eq("a"),any())).thenReturn(json.createObjectNode()
                    .put("status_code",200).put("valid",true).put("duration_ms",37)
                    .put("response_body","report test-token").put("response_body_truncated",true));
            String checkId=persisted.path("id").asString();
            var request=mvc.perform(MockMvcRequestBuilders.post("/api/v1/api-checks/market/a/{id}/run",checkId)
                    .queryParam("preview","true")).andReturn();
            var response=mvc.perform(MockMvcRequestBuilders.asyncDispatch(request)).andReturn().getResponse();
            assertEquals(200,response.getStatus());
            assertEquals("no-store",response.getHeader("Cache-Control"));
            var preview=json.readTree(response.getContentAsString());
            assertEquals("report ***",preview.path("response_body").asString());
            assertTrue(preview.path("response_body_truncated").asBoolean());
            verify(hub).runApi(eq("market"),eq("a"),any());
            var latest=db.queryForMap("select checked_at,evidence_json::text evidence from check_results_latest where check_id=?",checkId);
            assertEquals(java.time.Instant.parse(preview.path("checked_at").asString()),((java.sql.Timestamp)latest.get("checked_at")).toInstant());
            assertFalse(json.readTree(latest.get("evidence").toString()).path("http").has("response_body"));
            assertEquals(0,db.queryForObject("select count(*) from check_response_bodies where check_id=?",Integer.class,checkId));
        } finally {
            runs.destroy();
        }

        var access=new MenuAccess(db);
        String path="/api/v1/projects/market/instances/a/";
        db.update("update role_menu_permissions set can_read=false,can_write=false where role='OPERATOR' and menu_id='api'");
        assertFalse(access.allowed(path+"api-requests/test","OPERATOR",true));
        db.update("update role_menu_permissions set can_read=true,can_write=false where role='OPERATOR' and menu_id='api'");
        assertTrue(access.allowed(path+"api-requests/test","OPERATOR",true));
        assertFalse(access.allowed(path+"api-origins","OPERATOR",true));
    }
}
