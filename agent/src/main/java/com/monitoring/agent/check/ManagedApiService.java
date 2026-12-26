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
class ManagedApiService {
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

    List<Map<String,Object>> available(String project, String instance) {
        return db.queryForList("""
                select c->>'check_id' id,c->>'name' name from instances i
                cross join lateral jsonb_array_elements(i.collector_checks) c
                where i.project_id=? and i.instance_id=? and not exists(
                    select 1 from check_definitions d where d.project_id=i.project_id and d.instance_id=i.instance_id
                    and d.check_id=c->>'check_id' and d.enabled and d.api_revision>0)
                order by name
                """, project, instance);
    }

    private static boolean local(String method) {
        return Set.of("TCP","FILE","DIRECTORY").contains(method);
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
            if ("SDK".equals(old.path("method").asString())) {
                // SDK 점검은 등록된 Collector 구현만 호출한다. HTTP 요청으로 바꿀 수 없다.
                ApiRequestDefinition.require("SDK".equals(d.method()) && d.minutes()>=1 && d.minutes()<=10080);
                ObjectNode sdk = (ObjectNode)old;
                sdk.put("name",d.name()).put("automatic",automatic).put("minutes",d.minutes());
                return new Prepared(sdk,null,null,null,automatic);
            }
            ApiRequestDefinition.require(!"SDK".equals(d.method())
                    && (!local(d.method()) && !local(old.path("method").asString("")) || d.method().equals(old.path("method").asString())));
            boolean changed=List.of("method","url","auth","authKey","headers","params","body","tokenRequest").stream()
                    .anyMatch(key->!config.path(key).equals(old.path(key)));
            if (changed || (secret!=null && !secret.isBlank())) automatic=false;
            if (!d.auth().equals("NONE") && (secret==null || secret.isBlank())) {
                if (row.get("api_secret")==null || !d.auth().equals(old.path("auth").asString())
                        || !d.authKey().equals(old.path("authKey").asString())
                        || !config.path("tokenRequest").equals(old.path("tokenRequest"))
                        || !ApiRequestDefinition.requestOrigin(d.url()).equals(ApiRequestDefinition.requestOrigin(old.path("url").asString()))) {
                    throw new IllegalArgumentException("SECRET_REQUIRED");
                }
                secret=cipher.decrypt((byte[])row.get("api_secret"),(byte[])row.get("api_iv"));
            }
        }
        config.put("automatic",automatic);
        if (local(d.method()) || "SDK".equals(d.method())) {
            ApiRequestDefinition.require("NONE".equals(d.auth()) && d.tokenRequest()==null
                    && d.params().isEmpty() && d.headers().isEmpty() && d.body().isEmpty()
                    && d.minutes()>=1 && d.minutes()<=10080 && d.timeout()>=1 && d.timeout()<=30
                    && d.url()!=null && !d.url().isBlank() && d.url().length()<=1024 && !d.incomplete()
                    && !d.url().contains("${") && d.url().chars().noneMatch(Character::isISOControl));
            if ("SDK".equals(d.method())) return new Prepared(config,null,null,null,automatic);
            boolean tcp="TCP".equals(d.method());
            if (tcp) {
                ApiRequestDefinition.require(d.url().matches("[a-zA-Z0-9._-]+:[1-9][0-9]{0,4}")
                        && Integer.parseInt(d.url().substring(d.url().indexOf(':')+1))<=65535);
            } else {
                ApiRequestDefinition.require(d.url().startsWith("/") || d.url().matches("[A-Za-z]:[\\\\/].+"));
            }
            String age=d.expected();
            ApiRequestDefinition.require(age.isEmpty() || (!tcp && age.matches("[1-9][0-9]{0,4}") && Integer.parseInt(age)<=10080));
            ObjectNode command=json.createObjectNode().put("local_type",d.method()).put("target",d.url())
                    .put("seconds",d.timeout()).put("minutes",age.isEmpty()?0:Integer.parseInt(age));
            return new Prepared(config,command,null,null,automatic);
        }
        Set<String> allowed=Set.copyOf(origins(project,instance));
        var command=d.command(json,allowed,secret);
        var token=d.tokenRequest()==null?null:d.tokenRequest().command(json,allowed,secret,d.timeout());
        return new Prepared(config,command,token,secret,automatic);
    }

    @org.springframework.transaction.annotation.Transactional
    public ObjectNode save(String project,String instance,ApiRequestDefinition d) {
        ApiRequestDefinition.require(!d.name().isBlank() && d.name().length()<=120);
        Prepared p=prepare(project,instance,d);
        TokenCipher.EncryptedToken secret=p.secret()==null?null:cipher.encryptSecret(p.secret());
        byte[] data=secret==null?null:secret.ciphertext();
        byte[] iv=secret==null?null:secret.iv();
        boolean create=d.id()==null || d.id().isEmpty();
        String id=create?"icu-"+UUID.randomUUID():d.id();
        int revision=create?1:d.revision()+1;
        ObjectNode config=p.config().put("id",id).put("revision",revision);
        if (create && "SDK".equals(d.method())) {
            // Collector가 제공한 키만 등록한다. 같은 키를 다시 등록해도 이전 이력과 버전을 유지한다.
            config.put("id",d.url());
            var versions=db.queryForList("""
                    insert into check_definitions(project_id,instance_id,check_id,name,category,direction,
                        discovered_at,last_seen_at,monitoring_enabled,automatic_enabled,check_interval_seconds,api_request,api_revision)
                    select i.project_id,i.instance_id,c->>'check_id',?,c->>'category',c->>'direction',
                        now(),now(),true,?,?,?::jsonb,1
                    from instances i cross join lateral jsonb_array_elements(i.collector_checks) c
                    where i.project_id=? and i.instance_id=? and c->>'check_id'=?
                    on conflict(project_id,instance_id,check_id) do update set
                      name=excluded.name,enabled=true,monitoring_enabled=true,automatic_enabled=excluded.automatic_enabled,
                      check_interval_seconds=excluded.check_interval_seconds,api_request=excluded.api_request,
                      api_revision=check_definitions.api_revision+1
                    where check_definitions.api_revision=0 or not check_definitions.enabled
                    returning api_revision
                    """, Integer.class,d.name(),p.automatic(),d.minutes()*60,config.toString(),project,instance,d.url());
            if (versions.isEmpty()) throw new IllegalArgumentException("STALE_API");
            return config.put("revision",versions.getFirst());
        }
        if (create) {
            db.update("""
                    insert into check_definitions(project_id,instance_id,check_id,name,category,direction,
                        discovered_at,last_seen_at,monitoring_enabled,automatic_enabled,check_interval_seconds,
                        api_request,api_secret,api_iv,api_revision)
                    values(?,?,?,?,?,?,now(),now(),true,?,?,?::jsonb,?,?,1)
                    """,project,instance,id,d.name(),local(d.method())?"INTERNAL":"API",local(d.method())?null:"EXTERNAL",p.automatic(),d.minutes()*60,config.toString(),data,iv);
        } else {
            int count=db.update("""
                    update check_definitions set name=?,automatic_enabled=?,check_interval_seconds=?,
                        api_request=?::jsonb,api_secret=?,api_iv=?,api_revision=api_revision+1
                    where project_id=? and instance_id=? and check_id=? and api_revision=? and enabled
                    """,d.name(),p.automatic(),d.minutes()*60,config.toString(),data,iv,
                    project,instance,id,d.revision());
            if(count!=1) throw new IllegalArgumentException("STALE_API");
            if (d.store().equals("NEVER")) clearBody(project,instance,id);
            else if (d.store().equals("FAILED")) {
                db.update("delete from check_response_bodies where project_id=? and instance_id=? and check_id=? and not failed", project,instance,id);
                db.update("""
                        update check_results_latest r set evidence_json=r.evidence_json #- '{http,response_body}'
                        where r.project_id=? and r.instance_id=? and r.check_id=? and not exists (
                          select 1 from check_response_bodies b where b.project_id=r.project_id and b.instance_id=r.instance_id
                          and b.check_id=r.check_id and b.failed and b.checked_at=r.checked_at)
                        """, project,instance,id);
            }
        }
        return config;
    }

    @org.springframework.transaction.annotation.Transactional
    public void delete(String project,String instance,String id,int revision) {
        int count=db.update("""
                update check_definitions set enabled=false,monitoring_enabled=false,automatic_enabled=false,
                    api_request=null,api_secret=null,api_iv=null,api_revision=api_revision+1
                where project_id=? and instance_id=? and check_id=? and enabled and api_revision=? and api_revision>0
                  and api_request->>'method' <> 'SDK'
                """,project,instance,id,revision);
        if(count!=1) throw new IllegalArgumentException("STALE_API");
        db.update("""
                update incident_target_rules set enabled=false,revision=revision+1,changed_at=now()
                where project_id=? and instance_id=? and check_id=? and enabled
                """,project,instance,id);
        clearBody(project,instance,id);
    }

    Map<String,Object> response(String project,String instance,String id,Instant time) {
        return db.queryForList("""
                select body,truncated from check_response_bodies
                where project_id=? and instance_id=? and check_id=? and checked_at=?
                  and (not failed or checked_at>now()-interval '7 days')
                """,project,instance,id,java.sql.Timestamp.from(time)).stream().findFirst().orElse(Map.of());
    }

    private void clearBody(String project,String instance,String id) {
        db.update("delete from check_response_bodies where project_id=? and instance_id=? and check_id=?",project,instance,id);
        db.update("""
                update check_results_latest set evidence_json=evidence_json #- '{http,response_body}'
                where project_id=? and instance_id=? and check_id=?
                """,project,instance,id);
    }

    @Scheduled(fixedDelay = 3600000)
    void expire() {
        db.update("delete from check_response_bodies where failed and checked_at<=now()-interval '7 days'");
        db.update("""
                update check_results_latest r set evidence_json=r.evidence_json #- '{http,response_body}'
                from check_definitions d where d.project_id=r.project_id and d.instance_id=r.instance_id
                and d.check_id=r.check_id and d.api_revision>0 and r.status='DOWN' and r.checked_at<=now()-interval '7 days'
                and r.evidence_json #> '{http,response_body}' is not null
                """);
    }

    ObjectNode execute(String project,String instance,ApiRequestDefinition d,boolean test) throws Exception {
        return execute(project,instance,d,test,null);
    }

    ObjectNode execute(String project,String instance,ApiRequestDefinition d,boolean test,ObjectNode preview) throws Exception {
        Prepared p=prepare(project,instance,d);
        if (p.command()==null) throw new IllegalArgumentException("INVALID_API_REQUEST");
        if (d.incomplete()) {
            if (test) throw new IllegalArgumentException("MISSING_VARIABLE");
            return json.createObjectNode().put("status","UNKNOWN").put("checked_at",Instant.now().toString())
                    .put("result_code","CONFIGURATION_MISSING").put("message","점검 현황에서 조회값을 입력하세요.");
        }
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
        if (local(d.method())) {
            String status=reply.path("status").asString("");
            if (!Set.of("UP","DOWN").contains(status)) {
                String code=reply.path("code").asString("");
                throw new IllegalStateException(Set.of("TARGET_NOT_ALLOWED","COLLECTOR_BUSY").contains(code)?code:"REQUEST_FAILED");
            }
            String code=reply.path("result_code").asString("");
            ApiRequestDefinition.require(code.matches("[A-Z_]{1,64}"));
            String message=switch (code) {
                case "FILE_MISSING","DIRECTORY_MISSING" -> "경로 또는 읽기 권한을 확인하세요.";
                case "FILE_STALE","DIRECTORY_STALE" -> "설정한 시간 안에 갱신되지 않았습니다.";
                case "TCP_CONNECTION_FAILED" -> "포트에 연결할 수 없습니다.";
                case "TCP_TIMEOUT","CHECK_DEADLINE_EXCEEDED" -> "제한 시간을 초과했습니다.";
                default -> "UP".equals(status)?"점검 성공":"점검 실패";
            };
            return json.createObjectNode().put("status",status).put("checked_at",Instant.now().toString())
                    .put("duration_ms",reply.path("duration_ms").asLong()).put("result_code",code).put("message",message);
        }
        if (!reply.path("status_code").isNumber()) throw new IllegalStateException(
                Set.of("RESPONSE_TOO_LARGE","REQUEST_TIMEOUT","COLLECTOR_BUSY").contains(reply.path("code").asString(""))
                        ? reply.path("code").asString() : "REQUEST_FAILED");
        int status=reply.path("status_code").asInt();
        boolean valid=reply.path("valid").asBoolean(false);
        var matches=new java.util.ArrayList<Boolean>();
        matches.add(valid);
        if (!d.assertions().isEmpty()) {
            if (reply.path("response_body_truncated").asBoolean(false)) throw new IllegalStateException("ASSERTION_BODY_TRUNCATED");
            matches.addAll(ResponseAssertion.evaluate(d.assertions(),reply.path("response_body").asString(""),json));
            valid=!matches.contains(false);
        }
        boolean passed=valid && d.accepts(status);
        ObjectNode http=json.createObjectNode();
        http.put("method",d.method()).put("url",d.url().split("\\?",2)[0])
                .put("status_code",status).put("expected","HTTP "+d.expectedCodes())
                .put("response_bytes",reply.path("response_bytes").asLong());
        String body=reply.path("response_body").asString("").replace("\u0000","");
        String actual=reply.path("actual").asString("").replace("\u0000","");
        if (p.secret()!=null) {
            String header=p.command().path("headers").path(d.auth().equals("KEY")?d.authKey():"Authorization").asString("");
            if (header.isEmpty()) header=java.net.URLEncoder.encode(p.secret(),java.nio.charset.StandardCharsets.UTF_8);
            for (String value:List.of(header,header.substring(header.indexOf(' ')+1),p.secret())) {
                if (value.isEmpty()) continue;
                body=body.replace(value,"***");
                actual=actual.replace(value,"***");
            }
        }
        body=ResponseAssertion.mask(body);
        String checkedAt=Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS).toString();
        boolean truncated=reply.path("response_body_truncated").asBoolean();
        if (test || d.store().equals("ALWAYS") || (d.store().equals("FAILED") && !passed)) {
            http.put("response_body",body).put("response_body_truncated",truncated);
        } else if (preview!=null) {
            // 보관하지 않는 본문은 DB에 넘길 점검 결과와 분리한다.
            preview.put("checked_at",checkedAt).put("response_body",body).put("response_body_truncated",truncated);
        }
        ObjectNode result=json.createObjectNode();
        result.put("status",passed?"UP":"DOWN").put("checked_at",checkedAt)
                .put("duration_ms",reply.path("duration_ms").asLong()).put("result_code","HTTP_"+status)
                .put("message",passed?"점검 성공":!d.accepts(status)?"HTTP 상태 코드 불일치":"응답 본문 불일치");
        if(test) result.set("matches",json.valueToTree(matches));
        if(test) result.put("actual",actual).put("valid",valid).put("contentType",reply.path("content_type").asString(""));
        result.set("http",http);
        return result;
    }
}
