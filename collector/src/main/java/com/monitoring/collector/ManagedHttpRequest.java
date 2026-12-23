package com.monitoring.collector;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.StringReader;
import java.math.BigDecimal;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.Proxy;
import java.util.LinkedHashMap;
import java.util.Map;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Node;
import org.xml.sax.InputSource;

// ICU에서 승인한 주소에만 한 번 요청하고 리다이렉트는 따라가지 않는다.
final class ManagedHttpRequest {
    private static final int MAX_BYTES = 1024 * 1024;

    static Map<String, Object> run(JsonObject spec) {
        try {
            return execute(spec);
        } catch (java.net.SocketTimeoutException timeout) {
            return java.util.Collections.<String, Object>singletonMap("code","REQUEST_TIMEOUT");
        } catch (Exception failed) {
            String message = failed.getMessage();
            return java.util.Collections.<String, Object>singletonMap("code",
                    "RESPONSE_TOO_LARGE".equals(message) || "REQUEST_TIMEOUT".equals(message)
                            ? message : "REQUEST_FAILED");
        }
    }

    private static Map<String, Object> execute(JsonObject spec) throws Exception {
        URI target = new URI(text(spec,"url"));
        String method = text(spec,"method");
        String origin = target.getScheme() + "://" + target.getRawAuthority();
        if (!origin.equals(text(spec,"origin")) || target.getHost() == null
                || target.getUserInfo() != null || target.getFragment() != null
                || !target.getScheme().matches("https?") || !method.matches("GET|HEAD|POST")) {
            throw new IllegalArgumentException();
        }
        int timeout = spec.get("timeout").getAsInt() * 1000;
        if (timeout < 1000 || timeout > 30000) throw new IllegalArgumentException();
        long start = System.nanoTime();
        HttpURLConnection conn = (HttpURLConnection) target.toURL().openConnection(Proxy.NO_PROXY);
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setConnectTimeout(timeout);
            conn.setReadTimeout(timeout);
            conn.setRequestMethod(method);
            for (Map.Entry<String, JsonElement> header : spec.getAsJsonObject("headers").entrySet()) {
                String name = header.getKey();
                if (!name.matches("[A-Za-z0-9_-]+")
                        || name.matches("(?i)host|content-length|transfer-encoding|connection|proxy-.*|upgrade|cookie")) {
                    throw new IllegalArgumentException();
                }
                conn.setRequestProperty(name, header.getValue().getAsString());
            }
            if ("POST".equals(method)) {
                byte[] body = text(spec,"body").getBytes("UTF-8");
                if (body.length > 65536 || !spec.get("confirmed").getAsBoolean()) throw new IllegalArgumentException();
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(body.length);
                OutputStream out = conn.getOutputStream();
                try { out.write(body); } finally { out.close(); }
            }
            int status = conn.getResponseCode();
            if (status < 100) throw new java.io.IOException("INVALID_HTTP_RESPONSE");
            InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            if (stream != null) {
                try {
                    byte[] buffer = new byte[8192];
                    int n;
                    while ((n = stream.read(buffer)) != -1) {
                        if (bytes.size()+n > MAX_BYTES) throw new java.io.IOException("RESPONSE_TOO_LARGE");
                        if ((System.nanoTime()-start)/1000000L > timeout) throw new java.io.IOException("REQUEST_TIMEOUT");
                        bytes.write(buffer,0,n);
                    }
                } finally { stream.close(); }
            }
            Map<String,Object> result = new LinkedHashMap<String,Object>();
            result.put("duration_ms",Long.valueOf((System.nanoTime()-start)/1000000L));
            result.put("status_code",Integer.valueOf(status));
            result.put("response_bytes",Integer.valueOf(bytes.size()));
            String body = bytes.toString("UTF-8");
            String actual = extract(spec,body);
            if (spec.has("tokenRequest") && spec.get("tokenRequest").getAsBoolean()) {
                if (status / 100 == 2 && actual != null && actual.length() <= 8192) result.put("token",actual);
                return result;
            }
            boolean valid = matches(spec,actual);
            result.put("valid",Boolean.valueOf(valid));
            result.put("actual",actual == null ? "" : actual.substring(0,Math.min(256,actual.length())));
            result.put("content_type",conn.getContentType());
            result.put("response_body",new String(bytes.toByteArray(),0,Math.min(bytes.size(),32768),"UTF-8"));
            result.put("response_body_truncated",Boolean.valueOf(bytes.size()>32768));
            return result;
        } finally {
            conn.disconnect();
        }
    }

    static String extract(JsonObject spec, String body) {
        String kind = text(spec,"kind");
        if ("NONE".equals(kind)) return "";
        if ("CONTAINS".equals(kind) || "EXCLUDES".equals(kind)) {
            return Boolean.toString(body.contains(text(spec,"expected")));
        }
        try {
            String[] parts = text(spec,"path").replaceFirst("^\\$\\.|^/","").split("[./]");
            if ("JSON".equals(kind)) {
                JsonElement value = new JsonParser().parse(body);
                for (String part : parts) {
                    if (value.isJsonArray()) {
                        value = "length".equals(part) && !spec.has("tokenRequest")
                                ? new com.google.gson.JsonPrimitive(value.getAsJsonArray().size())
                                : value.getAsJsonArray().get(Integer.parseInt(part));
                    } else {
                        value = value.getAsJsonObject().get(part);
                    }
                }
                return value != null && value.isJsonPrimitive() ? value.getAsString() : null;
            }
            DocumentBuilderFactory f = DocumentBuilderFactory.newInstance();
            f.setFeature("http://apache.org/xml/features/disallow-doctype-decl",true);
            f.setExpandEntityReferences(false);
            f.setXIncludeAware(false);
            Node current = f.newDocumentBuilder().parse(new InputSource(new StringReader(body)));
            for (String part : parts) {
                current = current.getFirstChild();
                while (current != null && !part.equals(current.getNodeName())) current = current.getNextSibling();
                if (current == null) return null;
            }
            return current.getTextContent().trim();
        } catch (Exception invalid) {
            return null;
        } catch (StackOverflowError tooDeep) {
            return null;
        }
    }

    static boolean matches(JsonObject spec,String actual) {
        String kind = text(spec,"kind");
        if ("NONE".equals(kind)) return true;
        if (actual == null) return false;
        if ("CONTAINS".equals(kind)) return "true".equals(actual);
        if ("EXCLUDES".equals(kind)) return "false".equals(actual);
        String op = text(spec,"operator");
        String expected = text(spec,"expected");
        if ("EXISTS".equals(op)) return "JSON".equals(kind);
        if ("=".equals(op)) return expected.equals(actual);
        try {
            int cmp = new BigDecimal(actual).compareTo(new BigDecimal(expected));
            return (">=".equals(op) && cmp >= 0) || ("<=".equals(op) && cmp <= 0)
                    || (">".equals(op) && cmp > 0) || ("<".equals(op) && cmp < 0);
        } catch (NumberFormatException invalid) { return false; }
    }

    private static String text(JsonObject spec,String key) {
        return spec.get(key).getAsString();
    }
}
