package com.monitoring.agent.setting;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import tools.jackson.databind.ObjectMapper;

record RuleMail(String type, boolean managers, List<String> addresses, Integer delay) {
    static List<RuleMail> read(ObjectMapper json, Object value) {
        return Arrays.asList(json.readValue(value.toString(), RuleMail[].class));
    }

    static void validate(List<RuleMail> items, boolean certificate, Integer expiry) {
        if (items == null) return;
        var seen = new HashSet<String>();
        for (var item : items) {
            if (item == null || item.type == null || !seen.add(item.type)
                    || item.addresses == null || item.addresses.size() > 10
                    || (!item.managers && item.addresses.isEmpty())) {
                throw new IllegalArgumentException("INCIDENT_RULE_INVALID");
            }
            boolean valid = switch (item.type) {
                case "OPEN", "RECOVERY" -> item.delay == null;
                case "REMINDER" -> item.delay != null && item.delay >= 1 && item.delay <= 1440;
                case "NOTICE" -> certificate && item.delay != null && item.delay >= 1
                        && item.delay <= 365 && (expiry == null || item.delay > expiry);
                default -> false;
            };
            if (!valid) throw new IllegalArgumentException("INCIDENT_RULE_INVALID");
            item.addresses.forEach(SmtpSettingsController::validateEmail);
        }
    }
}
