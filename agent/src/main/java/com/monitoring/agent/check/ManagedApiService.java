package com.monitoring.agent.check;

import com.monitoring.agent.security.TokenCipher;
import com.monitoring.agent.transport.CollectorTransportHub;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

@Service
final class ManagedApiService {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final TokenCipher cipher;
    private final CollectorTransportHub hub;

    ManagedApiService(JdbcTemplate db, ObjectMapper json, TokenCipher cipher, CollectorTransportHub hub) {
        this.db = db;
        this.json = json;
        this.cipher = cipher;
        this.hub = hub;
    }

    List<String> origins(String project, String instance) {
        return db.queryForList("""
                select jsonb_array_elements_text(api_origins) from instances
                where project_id=? and instance_id=?
                """, String.class,project,instance);
    }

    void origins(String project, String instance, List<String> origins) {
        ApiRequestDefinition.require(origins.size() <= 100);
        for (String origin : origins) {
            ApiRequestDefinition.require(origin.length() <= 320 && origin.equals(ApiRequestDefinition.origin(origin)));
        }
        ApiRequestDefinition.require(db.update("""
                update instances set api_origins=?::jsonb where project_id=? and instance_id=?
                """,json.writeValueAsString(origins),project,instance)==1);
    }

    List<JsonNode> list(String project,String instance) {
        return db.query("""
                select api_request,api_revision,check_id,automatic_enabled from check_definitions
                where project_id=? and instance_id=? and enabled and api_revision>0
                order by discovered_at,check_id
                """,(rs,row)->((ObjectNode)json.readTree(rs.getString(1))).put("revision",rs.getInt(2))
                        .put("id",rs.getString(3)).put("automatic",rs.getBoolean(4)), project,instance);
    }

    private record Prepared(ObjectNode config,ObjectNode command,ObjectNode token,String secret,boolean automatic) {}

    private Prepared prepare(String project,String instance,ApiRequestDefinition d) {
        ApiRequestDefinition.require(json.writeValueAsBytes(d).length <= 65536);
        ObjectNode config=json.valueToTree(d);
        config.remove("secret");
        String secret = d.auth().equals("NONE") ? null : d.secret();
        boolean automatic=d.automatic();
        if (d.id()!=null && !d.id().isEmpty()) {
            List<Map<String,Object>> rows=db.queryForList("""
                    select api_request,api_secret,api_iv from check_definitions
                    where project_id=? and instance_id=? and check_id=? and api_revision=? and api_revision>0 and enabled
                    """,project,instance,d.id(),d.revision());
            if (rows.isEmpty()) throw new IllegalArgumentException("STALE_API");
            var row=rows.getFirst();
            JsonNode old=json.readTree(row.get("api_request").toString());
            boolean changed=List.of("method","url","auth","authKey","headers","params","body","tokenRequest").stream()
                    .anyMatch(key->!config.path(key).equals(old.path(key)));
            if (changed || (secret!=null && !secret.isBlank())) automatic=false;
            if (!d.auth().equals("NONE") && (secret==null || secret.isBlank())) {
                if (!d.url().equals(old.path("url").asString()) || !d.auth().equals(old.path("auth").asString())
                        || !d.authKey().equals(old.path("authKey").asString()) || !config.path("tokenRequest").equals(old.path("tokenRequest")) || row.get("api_secret")==null) {
                    throw new IllegalArgumentException("SECRET_REQUIRED");
                }
                secret=cipher.decrypt((byte[])row.get("api_secret"),(byte[])row.get("api_iv"));
            }
        }
        config.put("automatic",automatic);
        Set<String> allowed=Set.copyOf(origins(project,instance));
        var command=d.command(json,allowed,secret);
        var token=d.tokenRequest()==null?null:d.tokenRequest().command(json,allowed,secret,d.timeout());
        return new Prepared(config,command,token,secret,automatic);
    }

    ObjectNode save(String project,String instance,ApiRequestDefinition d) {
        ApiRequestDefinition.require(!d.name().isBlank() && d.name().length()<=120);
        Prepared p=prepare(project,instance,d);
        TokenCipher.EncryptedToken secret=p.secret()==null?null:cipher.encryptSecret(p.secret());
        byte[] data=secret==null?null:secret.ciphertext();
        byte[] iv=secret==null?null:secret.iv();
        boolean create=d.id()==null || d.id().isEmpty();
        String id=create?"icu-"+UUID.randomUUID():d.id();
        int revision=create?1:d.revision()+1;
        ObjectNode config=p.config().put("id",id).put("revision",revision);
        if (create) {
            db.update("""
                    insert into check_definitions(project_id,instance_id,check_id,name,category,direction,
                        discovered_at,last_seen_at,monitoring_enabled,automatic_enabled,check_interval_seconds,
                        api_request,api_secret,api_iv,api_revision)
                    values(?,?,?,?,'API','EXTERNAL',now(),now(),true,?,?,?::jsonb,?,?,1)
                    """,project,instance,id,d.name(),p.automatic(),d.minutes()*60,config.toString(),data,iv);
        } else {
            int count=db.update("""
                    update check_definitions set name=?,automatic_enabled=?,check_interval_seconds=?,
                        api_request=?::jsonb,api_secret=?,api_iv=?,api_revision=api_revision+1
                    where project_id=? and instance_id=? and check_id=? and api_revision=? and enabled
                    """,d.name(),p.automatic(),d.minutes()*60,config.toString(),data,iv,
                    project,instance,id,d.revision());
            if(count!=1) throw new IllegalArgumentException("STALE_API");
            if (d.store().equals("NEVER")) clearBody(project,instance,id);
        }
        return config;
    }

    void delete(String project,String instance,String id,int revision) {
        int count=db.update("""
                update check_definitions set enabled=false,monitoring_enabled=false,automatic_enabled=false,
                    api_request=null,api_secret=null,api_iv=null,api_revision=api_revision+1
                where project_id=? and instance_id=? and check_id=? and enabled and api_revision=? and api_revision>0
                """,project,instance,id,revision);
        if(count!=1) throw new IllegalArgumentException("STALE_API");
        clearBody(project,instance,id);
    }

    private void clearBody(String project,String instance,String id) {
        db.update("""
                update check_results_latest set evidence_json=evidence_json #- '{http,response_body}'
                where project_id=? and instance_id=? and check_id=?
                """,project,instance,id);
    }

    @Scheduled(fixedDelay = 3600000)
    void expire() {
        db.update("""
                update check_results_latest r set evidence_json=r.evidence_json #- '{http,response_body}'
                from check_definitions d where d.project_id=r.project_id and d.instance_id=r.instance_id
                and d.check_id=r.check_id and d.api_revision>0 and r.central_received_at<now()-interval '7 days'
                and r.evidence_json #> '{http,response_body}' is not null
                """);
    }

    ObjectNode execute(String project,String instance,ApiRequestDefinition d,boolean test) throws Exception {
        Prepared p=prepare(project,instance,d);
        if (!Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from instances i join projects p using(project_id)
                  where i.project_id=? and i.instance_id=? and i.enabled and p.enabled and i.transport_mode='WSS')
                """,Boolean.class,project,instance))) throw new IllegalStateException("COLLECTOR_DISCONNECTED");
        if (p.token()!=null) {
            var token=hub.runApi(project,instance,p.token());
            String value=token.path("token").asString("");
            if (token.path("status_code").asInt()/100!=2 || !value.matches("[!-~]{1,8192}")) {
                throw new IllegalStateException("TOKEN_REQUEST_FAILED");
            }
            ((ObjectNode)p.command().get("headers")).put("Authorization","Bearer "+value);
        }
        JsonNode reply=hub.runApi(project,instance,p.command());
        if (!reply.path("status_code").isNumber()) throw new IllegalStateException(
                Set.of("RESPONSE_TOO_LARGE","REQUEST_TIMEOUT","COLLECTOR_BUSY").contains(reply.path("code").asString(""))
                        ? reply.path("code").asString() : "REQUEST_FAILED");
        int status=reply.path("status_code").asInt();
        boolean valid=reply.path("valid").asBoolean(false);
        boolean passed=valid && status==d.code();
        ObjectNode http=json.createObjectNode();
        http.put("method",d.method()).put("url",d.url().split("\\?",2)[0])
                .put("status_code",status).put("expected","HTTP "+d.code())
                .put("response_bytes",reply.path("response_bytes").asLong());
        String body=reply.path("response_body").asString("").replace("\u0000","");
        String actual=reply.path("actual").asString("").replace("\u0000","");
        if (p.secret()!=null) {
            String header=p.command().path("headers").path(d.auth().equals("KEY")?d.authKey():"Authorization").asString();
            for (String value:List.of(header,header.substring(header.indexOf(' ')+1),p.secret())) {
                body=body.replace(value,"***");
                actual=actual.replace(value,"***");
            }
        }
        if (test || d.store().equals("ALWAYS") || (d.store().equals("FAILED") && !passed)) {
            http.put("response_body",body).put("response_body_truncated",reply.path("response_body_truncated").asBoolean());
        }
        ObjectNode result=json.createObjectNode();
        result.put("status",passed?"UP":"DOWN").put("checked_at",Instant.now().toString())
                .put("duration_ms",reply.path("duration_ms").asLong()).put("result_code","HTTP_"+status)
                .put("message",passed?"점검 성공":status!=d.code()?"HTTP 상태 코드 불일치":"응답 본문 불일치");
        if(test) result.put("actual",actual).put("valid",valid).put("contentType",reply.path("content_type").asString(""));
        result.set("http",http);
        return result;
    }
}
