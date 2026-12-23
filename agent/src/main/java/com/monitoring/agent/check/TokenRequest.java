package com.monitoring.agent.check;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.Set;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

// 서명 키는 ICU에 두고, 토큰 발급 요청과 실제 점검은 같은 Collector에서 수행한다.
record TokenRequest(String url, String body, String signingText, String authorization, String path) {
    ObjectNode command(ObjectMapper json, Set<String> origins, String secret, int timeout) {
        String origin = ApiRequestDefinition.origin(url);
        if (!origins.contains(origin)) throw new IllegalArgumentException("ORIGIN_NOT_ALLOWED");
        ApiRequestDefinition.require(origin.startsWith("https://") && !signingText.isBlank()
                && authorization.contains("{{signature}}") && path.matches("(\\$\\.)?[\\w-]+(\\.[\\w-]+){0,15}"));
        String timestamp = Instant.now().toString();
        String nonce = UUID.randomUUID().toString();
        String payload = expand(body, timestamp, nonce);
        String signed = expand(signingText, timestamp, nonce).replace("{{body}}", payload);
        String header = expand(authorization,timestamp,nonce).replace("{{signature}}",sign(secret, signed));
        ApiRequestDefinition.require(!header.matches("(?s).*\\p{Cntrl}.*") && header.length() <= 4096);
        ObjectNode cmd = json.createObjectNode();
        cmd.put("origin",origin).put("url",url).put("method","POST").put("confirmed",true)
                .put("timeout",timeout).put("body",payload).put("kind","JSON").put("path",path)
                .put("operator","=").put("expected","").put("tokenRequest",true);
        cmd.putObject("headers").put("Content-Type","application/json").put("Authorization",header);
        ApiRequestDefinition.require(json.writeValueAsBytes(cmd).length <= 65536);
        return cmd;
    }

    private static String expand(String template, String timestamp, String nonce) {
        return template.replace("{{timestamp}}",timestamp).replace("{{nonce}}",nonce);
    }

    private static String sign(String secret, String text) {
        try {
            Mac mac=Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8),"HmacSHA256"));
            return Base64.getEncoder().encodeToString(mac.doFinal(text.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException failure) {
            throw new IllegalStateException("SIGNING_UNAVAILABLE");
        }
    }
}
