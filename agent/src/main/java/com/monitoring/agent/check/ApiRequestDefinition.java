package com.monitoring.agent.check;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

record ApiRequestDefinition(
        String id, int revision, String name, String method, String url, List<Pair> params,
        List<Pair> headers, String body, boolean confirmed, String auth, String authKey,
        String secret, int code, String kind, String path, String operator, String expected,
        int timeout, String store, boolean automatic, int minutes, TokenRequest tokenRequest) {
    record Pair(String key, String value, boolean enabled) {}

    static String origin(String url) {
        URI uri = URI.create(url);
        require(uri.getHost() != null && uri.getRawUserInfo() == null && uri.getRawFragment() == null
                && Set.of("https","http").contains(uri.getScheme())
                && uri.getPort() != 0 && uri.getPort() <= 65535
                && !uri.getRawAuthority().endsWith(":") && !url.contains("\\"));
        return uri.getScheme() + "://" + uri.getRawAuthority();
    }

    static void require(boolean valid) {
        if (!valid) throw new IllegalArgumentException("INVALID_API_REQUEST");
    }

    private static void header(Map<String,String> headers, String key, String value) {
        require(key.matches("[A-Za-z0-9_-]{1,100}") && !key.matches(
                "(?i)host|content-length|connection|upgrade|transfer-encoding|proxy-.*|cookie|expect|te|trailer")
                && !value.matches("(?s).*\\p{Cntrl}.*") && headers.put(key,value) == null);
    }

    ObjectNode command(ObjectMapper json, Set<String> origins, String credential) {
        String origin = origin(url);
        if (!origins.contains(origin)) throw new IllegalArgumentException("ORIGIN_NOT_ALLOWED");
        require(method.matches("GET|POST|HEAD") && (method.equals("POST") ? confirmed : body.isEmpty())
                && (!method.equals("HEAD") || kind.equals("NONE"))
                && minutes >= 1 && minutes <= 10080 && timeout >= 1 && timeout <= 30
                && code >= 100 && code <= 599 && store.matches("NEVER|FAILED|ALWAYS")
                && kind.matches("NONE|JSON|XML|CONTAINS|EXCLUDES")
                && operator.matches("=|>=|<=|>|<") && params.size() <= 100 && headers.size() <= 100
                && auth.matches("NONE|KEY|BEARER|BASIC|SIGNED") && url.length() <= 2048
                && (!kind.matches("JSON|XML") || path.matches("(\\$\\.|/)?[\\w-]+([./][\\w-]+){0,31}"))
                && (kind.equals("NONE") || !expected.isEmpty()));
        require(auth.equals("SIGNED") == (tokenRequest != null));
        StringBuilder query = new StringBuilder(url);
        boolean first = !url.contains("?");
        for (Pair pair : params) {
            if (!pair.enabled()) continue;
            require(!pair.key().isBlank());
            query.append(first ? '?' : '&').append(URLEncoder.encode(pair.key(), StandardCharsets.UTF_8))
                    .append('=').append(URLEncoder.encode(pair.value(),StandardCharsets.UTF_8));
            first = false;
        }
        Map<String,String> fields = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        for (Pair pair : headers) {
            require(!pair.key().matches("(?i)authorization|.*api[-_]?key|.*token.*|.*secret.*|cookie"));
            if (pair.enabled()) header(fields,pair.key(),pair.value());
        }
        if (method.equals("POST")) fields.putIfAbsent("Content-Type","application/json; charset=UTF-8");
        if (!auth.equals("NONE")) {
            require(origin.startsWith("https://") && credential != null && !credential.isBlank()
                    && credential.length() <= 4096);
            if (auth.equals("KEY")) header(fields,authKey,credential);
            if (auth.equals("BEARER")) header(fields,"Authorization","Bearer " + credential);
            if (auth.equals("BASIC")) {
                require(credential.indexOf(':') > 0);
                header(fields,"Authorization","Basic " + Base64.getEncoder().encodeToString(
                        credential.getBytes(StandardCharsets.UTF_8)));
            }
        }
        ObjectNode command = json.createObjectNode();
        command.put("origin",origin).put("url",query.toString()).put("method",method)
                .put("confirmed",confirmed).put("body",body).put("timeout",timeout)
                .put("kind",kind).put("path",path).put("operator",operator).put("expected",expected);
        command.set("headers",json.valueToTree(fields));
        require(json.writeValueAsBytes(command).length <= 65536);
        return command;
    }
}
