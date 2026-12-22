package com.monitoring.agent.transport;

import com.monitoring.agent.security.ProjectAccess;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.databind.ObjectMapper;
import tools.jackson.core.type.TypeReference;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/instances/{instanceId}/ip-blocks")
public class IpBlockController {
    private static final int MAX_BLOCKS = 100;
    private static final TypeReference<Map<String, IpBlockDetail>> DETAILS = new TypeReference<>() {};
    private static final Pattern IP_LITERAL =
            Pattern.compile(
                    "(?:[0-9]{1,3}\\.){3}[0-9]{1,3}|[a-fA-F0-9.]*:[a-fA-F0-9:.]*(?:%[a-zA-Z0-9_.-]+)?");
    private final JdbcTemplate db;
    private final CollectorTransportHub hub;
    private final ObjectMapper json;

    public IpBlockController(JdbcTemplate db, CollectorTransportHub hub, ObjectMapper json) {
        this.db = db;
        this.hub = hub;
        this.json = json;
    }

    @GetMapping
    public Blocks list(
            @PathVariable("projectId") String project,
            @PathVariable("instanceId") String instance) {
        requireAdmin();
        return load(project, instance, false);
    }

    @PutMapping
    @ResponseStatus(HttpStatus.ACCEPTED)
    @Transactional
    public Blocks update(
            @PathVariable("projectId") String project,
            @PathVariable("instanceId") String instance,
            @RequestBody IpBlockWrite value) {
        requireAdmin();
        String ip = normalize(value.ip());
        if (value.blocked() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "BLOCKED_REQUIRED");
        }
        IpBlockDetail detail = value.blocked() ? detail(value) : null;
        Blocks current = load(project, instance, true);
        var ips = new ArrayList<>(current.ips());
        var details = new LinkedHashMap<>(current.details());
        if (value.blocked()) {
            if (ips.contains(ip)) {
                return current;
            }
            if (!current.available()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "IP_BLOCKING_UNAVAILABLE");
            }
            if (ips.size() >= MAX_BLOCKS) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "IP_BLOCK_LIMIT");
            }
            ips.add(ip);
            if (detail != null) {
                details.put(ip, detail);
            }
        } else if (!ips.remove(ip)) {
            return current;
        } else {
            details.remove(ip);
        }
        db.update(
                """
                update instances
                set blocked_ips = ?::jsonb, ip_block_details = ?::jsonb,
                    ip_block_revision = ip_block_revision + 1
                where project_id = ? and instance_id = ?
                """,
                json.writeValueAsString(ips),
                json.writeValueAsString(details),
                project,
                instance);
        return new Blocks(ips, details, current.available(), false);
    }

    private Blocks load(String project, String instance, boolean lock) {
        var rows =
                db.queryForList(
                        """
                        select i.blocked_ips::text as ips, i.ip_block_details::text as details,
                            i.ip_block_revision,
                            (i.enabled and p.enabled and i.transport_mode = 'WSS') as eligible
                        from instances i join projects p using(project_id)
                        where i.project_id = ? and i.instance_id = ?
                        """
                                + (lock ? " for update of i" : ""),
                        project,
                        instance);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "INSTANCE_NOT_FOUND");
        }
        var row = rows.getFirst();
        boolean available =
                Boolean.TRUE.equals(row.get("eligible"))
                        && hub.ipBlockingAvailable(project, instance);
        return new Blocks(
                List.of(json.readValue(row.get("ips").toString(), String[].class)),
                json.readValue(row.get("details").toString(), DETAILS),
                available,
                available
                        && hub.ipBlocksApplied(
                                project,
                                instance,
                                ((Number) row.get("ip_block_revision")).longValue()));
    }

    private static IpBlockDetail detail(IpBlockWrite value) {
        // Older clients can still register address-only rules.
        if (value.requester() == null && value.reason() == null) {
            return null;
        }
        String requester = value.requester() == null ? "" : value.requester().strip();
        String reason = value.reason() == null ? "" : value.reason().strip();
        if (requester.isEmpty() || requester.length() > 80 || reason.isEmpty() || reason.length() > 500) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_IP_BLOCK_DETAILS");
        }
        return new IpBlockDetail(requester, reason);
    }

    private static void requireAdmin() {
        if (!ProjectAccess.hasRole("ADMIN")) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
        }
    }

    private static String normalize(String ip) {
        if (ip != null && ip.length() <= 64 && IP_LITERAL.matcher(ip).matches()) {
            try {
                int scope = ip.indexOf('%');
                if (ip.indexOf(':') < 0) {
                    String[] octets = ip.split("\\.");
                    byte[] bytes = new byte[4];
                    for (int i = 0; i < bytes.length; i++) {
                        int value = Integer.parseInt(octets[i]);
                        if (value > 255) {
                            throw new UnknownHostException();
                        }
                        bytes[i] = (byte) value;
                    }
                    return InetAddress.getByAddress(bytes).getHostAddress();
                }
                return InetAddress.getByName(scope < 0 ? ip : ip.substring(0, scope))
                        .getHostAddress();
            } catch (UnknownHostException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_IP");
            }
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_IP");
    }

    public record IpBlockWrite(String ip, Boolean blocked, String requester, String reason) {}

    public record IpBlockDetail(String requester, String reason) {}

    public record Blocks(
            List<String> ips, Map<String, IpBlockDetail> details, boolean available, boolean applied) {}
}
