package com.monitoring.agent.check;

import java.io.StringReader;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Node;
import org.xml.sax.InputSource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

record ResponseAssertion(String kind, String path, String operator, String expected) {
    ResponseAssertion {
        ApiRequestDefinition.require(Set.of("JSON","XML","CONTAINS","EXCLUDES").contains(kind)
                && Set.of("=","<",">","<=",">=","EXISTS").contains(operator)
                && ("EXISTS".equals(operator) ? "JSON".equals(kind) : !expected.isEmpty())
                && (!(kind.equals("JSON") || kind.equals("XML"))
                    || path.matches("(\\$\\.|/)?[\\w-]+([./][\\w-]+){0,31}")));
    }

    // 첫 조건은 기존 Collector가 판정한다. 추가 조건은 같은 응답을 한 번만 파싱한다.
    static List<Boolean> evaluate(List<ResponseAssertion> rules, String body, ObjectMapper json) {
        JsonNode parsed = null;
        Node xml = null;
        try {
            if (rules.stream().anyMatch(r -> r.kind.equals("JSON"))) parsed = json.readTree(body);
            if (rules.stream().anyMatch(r -> r.kind.equals("XML"))) {
                var factory = DocumentBuilderFactory.newInstance();
                factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
                factory.setXIncludeAware(false);
                factory.setExpandEntityReferences(false);
                factory.setAttribute(javax.xml.XMLConstants.ACCESS_EXTERNAL_DTD,"");
                factory.setAttribute(javax.xml.XMLConstants.ACCESS_EXTERNAL_SCHEMA,"");
                xml = factory.newDocumentBuilder().parse(new InputSource(new StringReader(body)));
            }
        } catch (Exception invalid) {
            // 파싱할 수 없는 형식은 조건 불일치로 처리한다.
        }
        JsonNode root = parsed;
        Node document = xml;
        return rules.stream().map(r -> r.matches(body,root,document)).toList();
    }

    private boolean matches(String body, JsonNode value, Node node) {
        if (kind.equals("CONTAINS")) return body.contains(expected);
        if (kind.equals("EXCLUDES")) return !body.contains(expected);
        try {
            String actual;
            String[] parts = path.replaceFirst("^\\$\\.|^/","").split("[./]");
            if (kind.equals("JSON")) {
                if (value == null) return false;
                for (String part : parts) {
                    if (value.isArray() && part.equals("length")) value = tools.jackson.databind.node.IntNode.valueOf(value.size());
                    else value = value.isArray() ? value.path(Integer.parseInt(part)) : value.path(part);
                }
                if (value.isNull() || value.isMissingNode()) return false;
                if ("EXISTS".equals(operator)) return true;
                if (value.isContainer()) return false;
                actual = value.asString();
            } else {
                for (String part : parts) {
                    if (node == null) return false;
                    node = node.getFirstChild();
                    while (node != null && !part.equals(node.getNodeName())) node = node.getNextSibling();
                }
                if (node == null) return false;
                actual = node.getTextContent().trim();
            }
            if ("=".equals(operator)) return expected.equals(actual);
            int cmp = new BigDecimal(actual).compareTo(new BigDecimal(expected));
            return switch (operator) {
                case ">=" -> cmp >= 0;
                case "<=" -> cmp <= 0;
                case ">" -> cmp > 0;
                default -> cmp < 0;
            };
        } catch (NumberFormatException invalid) {
            return false;
        }
    }

    private static final Pattern SENSITIVE = Pattern.compile(
            "(?i)(\"(?:authorization|cookie|set-cookie|[\\w-]*(?:token|password|secret|api[_-]?key))\"\\s*:\\s*)\"(?:[^\"\\\\]++|\\\\.)*+(?:\"|$)");
    static String mask(String body) {
        String safe = SENSITIVE.matcher(body).replaceAll("$1\"***\"");
        byte[] bytes = safe.getBytes(StandardCharsets.UTF_8);
        if (bytes.length <= 32768) return safe;
        int end = 32768;
        while ((bytes[end] & 0xc0) == 0x80) end--;
        return new String(bytes,0,end,StandardCharsets.UTF_8);
    }
}
