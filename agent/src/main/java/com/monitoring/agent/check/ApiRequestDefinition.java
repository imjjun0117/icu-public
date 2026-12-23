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
        int timeout, String store, boolean automatic, int minutes, TokenRequest tokenRequest, String codes,
        List<ResponseAssertion> assertions) {
    ApiRequestDefinition {
        assertions = assertions == null ? List.of() : List.copyOf(assertions);
        require(assertions.size() <= 15 && (assertions.isEmpty() ||
                (!"NONE".equals(kind) && ("GET".equals(method) || "POST".equals(method)))));
    }
    record Pair(String key, String value, boolean enabled) {}

    static String origin(String url) {
        URI uri = URI.create(url);
        require(uri.getHost() != null && uri.getRawUserInfo() == null && uri.getRawFragment() == null
                && Set.of("https","http").contains(uri.getScheme())
                && uri.getPort() != 0 && uri.getPort() <= 65535
                && !uri.getRawAuthority().endsWith(":") && !url.contains("\\"));
        return uri.getScheme() + "://" + uri.getRawAuthority();
    }

    static String requestOrigin(String url) {
        String origin = origin(url.replaceAll("\\{\\{[a-zA-Z0-9_]+}}", "placeholder"));
        require(url.startsWith(origin));
        return origin;
    }

    static void require(boolean valid) {
        if (!valid) throw new IllegalArgumentException("INVALID_API_REQUEST");
    }

    private static void header(Map<String,String> headers, String key, String value) {
        require(key.matches("[A-Za-z0-9_-]{1,100}") && !key.matches(
                "(?i)host|content-length|connection|upgrade|transfer-encoding|proxy-.*|cookie|expect|te|trailer")
                && !value.matches("(?s).*\\p{Cntrl}.*") && headers.put(key,value) == null);
    }

    String expectedCodes() {
        return codes == null ? String.valueOf(code) : codes;
    }

    boolean accepts(int status) {
        String spec = expectedCodes();
        require(spec.length() <= 120 && spec.matches("[1-5][0-9]{2}(-[1-5][0-9]{2})?(,[1-5][0-9]{2}(-[1-5][0-9]{2})?)*"));
        boolean match = false;
        for (String item : spec.split(",")) {
            int low = Integer.parseInt(item.substring(0, 3));
            int high = item.length() == 3 ? low : Integer.parseInt(item.substring(4));
            require(low <= high);
            match |= low <= status && status <= high;
        }
        return match;
    }

    boolean incomplete() {
        return url.contains("{{") || body.contains("{{");
    }

    ObjectNode command(ObjectMapper json, Set<String> origins, String credential) {
        accepts(code);
        String origin = requestOrigin(url);
        require(!incomplete() || !automatic);
        if (!origins.contains(origin)) throw new IllegalArgumentException("ORIGIN_NOT_ALLOWED");
        require(method.matches("GET|POST|HEAD") && (method.equals("POST") ? confirmed : body.isEmpty())
                && (!method.equals("HEAD") || kind.equals("NONE"))
                && minutes >= 1 && minutes <= 10080 && timeout >= 1 && timeout <= 30
                && code >= 100 && code <= 599 && store.matches("NEVER|FAILED|ALWAYS")
                && kind.matches("NONE|JSON|XML|CONTAINS|EXCLUDES")
                && (operator.matches("=|>=|<=|>|<") || (operator.equals("EXISTS") && kind.equals("JSON"))) && params.size() <= 100 && headers.size() <= 100
                && auth.matches("NONE|KEY|QUERY|FORM|BEARER|BASIC|SIGNED") && url.length() <= 2048
                && (!kind.matches("JSON|XML") || path.matches("(\\$\\.|/)?[\\w-]+([./][\\w-]+){0,31}"))
                && (kind.equals("NONE") || operator.equals("EXISTS") || !expected.isEmpty()));
        require(auth.equals("SIGNED") == (tokenRequest != null));
        StringBuilder query = new StringBuilder(url);
        boolean first = !url.contains("?");
        for (Pair pair : params) {
            if (!pair.enabled()) continue;
            require(!pair.key().isBlank());
            query.append(first ? '?' : '&').append(URLEncoder.encode(pair.key(), StandardCharsets.UTF_8))
                    .append('=').append(URLEncoder.encode(pair.value().equals("{{yyyyMMdd}}")
                            ? java.time.LocalDate.now(java.time.ZoneId.of("Asia/Seoul")).format(java.time.format.DateTimeFormatter.BASIC_ISO_DATE)
                            : pair.value(),StandardCharsets.UTF_8));
            first = false;
        }
        Map<String,String> fields = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        for (Pair pair : headers) {
            require(!pair.key().matches("(?i)authorization|.*api[-_]?key|.*token.*|.*secret.*|cookie"));
            if (pair.enabled()) header(fields,pair.key(),pair.value());
        }
        if (method.equals("POST") && !body.isEmpty()) {
            fields.putIfAbsent("Content-Type","application/json; charset=UTF-8");
            if (fields.get("Content-Type").split(";",2)[0].equalsIgnoreCase("application/json") && !incomplete()) {
                try {
                    require(!json.reader().with(tools.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                            .readTree(body).isMissingNode());
                } catch (tools.jackson.core.JacksonException invalid) {
                    throw new IllegalArgumentException("INVALID_JSON");
                }
            }
        }
        String content = body;
        if (!auth.equals("NONE")) {
            require(origin.startsWith("https://") && credential != null && !credential.isBlank()
                    && credential.length() <= 4096);
            if (auth.equals("QUERY") || auth.equals("FORM")) {
                require(authKey.matches("[A-Za-z0-9_-]{1,100}"));
                String pair = authKey + "=" + URLEncoder.encode(credential, StandardCharsets.UTF_8);
                if (auth.equals("QUERY")) {
                    query.append(first ? '?' : '&').append(pair);
                } else {
                    require(method.equals("POST") && fields.getOrDefault("Content-Type","").split(";",2)[0]
                            .equalsIgnoreCase("application/x-www-form-urlencoded"));
                    content += (body.isEmpty() ? "" : "&") + pair;
                }
            }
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
                .put("confirmed",confirmed).put("body",content).put("timeout",timeout)
                .put("kind",kind).put("path",path).put("operator",operator).put("expected",expected);
        command.set("headers",json.valueToTree(fields));
        require(json.writeValueAsBytes(command).length <= 65536);
        return command;
    }
}
