package com.monitoring.agent.transport;

import com.monitoring.agent.security.ProjectAccess;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

// 대상 WAS를 호출하지 않고 권한 내 중앙 요청 기록 조회
@RestController
public class XlogController {
    private static final String ROWS =
            """
            select
                e.id
                ,e.project_id
                ,e.instance_id
                ,p.display_name as project_name
                ,i.display_name as instance_name
                ,e.received_at
                ,e.started_at, e.duration_ms, e.status, e.method, e.path, e.client_ip
            """;
    private static final String SCOPE =
            """
            from xlog_events e
            join projects p on p.project_id = e.project_id
            join instances i on i.project_id = e.project_id and i.instance_id = e.instance_id
            where __ACCESS__
            """;

    private final JdbcTemplate db;
    private final CollectorTransportHub transport;

    public XlogController(JdbcTemplate db, CollectorTransportHub transport) {
        this.db = db;
        this.transport = transport;
    }

    @GetMapping("/api/v1/xlog")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Map<String, Object> read(
            @RequestParam(defaultValue = "", name = "project") String project,
            @RequestParam(defaultValue = "", name = "instance") String instance,
            @RequestParam(defaultValue = "60", name = "minutes") int minutes,
            @RequestParam(defaultValue = "false", name = "chart") boolean chart,
            @RequestParam(defaultValue = "", name = "search") String search,
            @RequestParam(defaultValue = "", name = "path") String path,
            @RequestParam(defaultValue = "false", name = "errorsOnly") boolean errorsOnly,
            @RequestParam(defaultValue = "0", name = "beforeId") long beforeId,
            @RequestParam(defaultValue = "0", name = "afterId") long afterId,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(defaultValue = "20", name = "size") int size,
            @RequestParam(defaultValue = "true", name = "include_timings") boolean includeTimings) {
        if (minutes < 5
                || minutes > 1440
                || path.length() > 200
                || search.length() > 200
                || (chart && (page != null || beforeId > 0))
                || beforeId < 0
                || afterId < 0
                || (afterId > 0 && (beforeId > 0 || page != null))
                || (page != null && page < 0)
                || (size != 20 && size != 50 && size != 100)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_XLOG_FILTER");
        }

        long windowStart = Instant.now().toEpochMilli() - minutes * 60_000L;
        List<Object> args = new ArrayList<>(List.of(project, project, instance, instance, windowStart));
        String filter =
                scope()
                        + """
                            and (? = '' or e.project_id = ?)
                            and (? = '' or e.instance_id = ?)
                            and e.started_at >= ?::bigint
                        """;
        if (!path.isEmpty()) {
            filter += " and strpos(e.path, ?) > 0";
            args.add(path);
        }
        filter += searchCondition(search, args) + " and (not ? or e.status >= 400)";
        args.add(errorsOnly);

        String timings =
                includeTimings
                        ? """
                    ,coalesce(avg(e.duration_ms), 0) as average_ms
                    ,coalesce(percentile_cont(0.95) within group (
                        order by e.duration_ms), 0) as p95_ms
                """
                        : ",null::numeric as average_ms,null::double precision as p95_ms ";
        Map<String, Object> summary =
                db.queryForMap(
                        """
                select count(*) as count
                    ,count(*) filter (where e.status >= 400) as errors
                """
                                + timings
                                + filter,
                        args.toArray());
        if (beforeId > 0) {
            filter += " and e.id < ?";
            args.add(beforeId);
        }
        if (afterId > 0) {
            filter += " and e.id > ?";
            args.add(afterId);
        }

        Map<String, Object> result = new HashMap<>();
        if (chart) {
            // 차트는 순서와 무관하게 ID로 병합한다. 전체 행 정렬은 생략한다.
            List<long[]> points =
                    db.query(
                            """
                            select
                                e.id
                                ,e.started_at
                                ,e.duration_ms
                                ,e.status
                            """
                                    + filter,
                            (rs, index) -> new long[] {rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getInt(4)},
                            args.toArray());
            result.put("points", points);
            result.put("items", List.of());
        } else {
            filter += " order by e.id desc";
            if (page != null) {
                filter += " limit ? offset ?";
                args.add(size);
                args.add((long) page * size);
            }
            result.put("items", db.query(ROWS + filter, this::requestRow, args.toArray()));
        }

        Long enabled =
                db.queryForObject(
                        """
                select count(distinct p.project_id) from projects p join instances i using(project_id)
                where p.enabled and i.xlog_enabled and __ACCESS__
                    and (? = '' or p.project_id = ?)
                    and (? = '' or i.instance_id = ?)
                """
                                .replace("__ACCESS__", ProjectAccess.sql("p.project_id")),
                        Long.class,
                        project,
                        project,
                        instance,
                        instance);
        List<Map<String, Object>> eligible =
                db.queryForList(
                        """
                select i.project_id,i.instance_id
                from instances i join projects p using(project_id)
                where i.enabled and p.enabled and i.xlog_enabled
                    and i.transport_mode = 'WSS' and __ACCESS__
                    and (? = '' or i.project_id = ?)
                    and (? = '' or i.instance_id = ?)
                """
                                .replace("__ACCESS__", ProjectAccess.sql("i.project_id")),
                        project,
                        project,
                        instance,
                        instance);
        long connected =
                eligible.stream()
                        .filter(
                                row ->
                                        transport.isConnected(
                                                row.get("project_id").toString(),
                                                row.get("instance_id").toString()))
                        .count();
        result.put("window_start", windowStart);
        result.put("summary", summary);
        result.put("enabled_projects", enabled == null ? 0 : enabled);
        result.put("eligible_instances", eligible.size());
        result.put("connected_instances", connected);
        return result;
    }

    private String scope() {
        return SCOPE.replace("__ACCESS__", ProjectAccess.sql("e.project_id"));
    }

    private String searchCondition(String search, List<Object> args) {
        String term = search.strip().toLowerCase(Locale.ROOT);
        if (term.isEmpty()) {
            return "";
        }
        args.add(term);
        if (term.matches("(?:[0-9]{1,3}[.]){3}[0-9]{1,3}") || (term.contains(":") && term.matches("[a-f0-9:]+"))) {
            return " and lower(e.client_ip) = ?";
        }
        args.add(term);
        return " and (strpos(lower(e.path), ?) > 0 or strpos(lower(e.client_ip), ?) > 0)";
    }

    static Map<String, Object> payload(ResultSet rs) throws SQLException {
        var fields = new HashMap<String, Object>();
        fields.put("started_at", rs.getLong("started_at"));
        fields.put("duration_ms", rs.getLong("duration_ms"));
        fields.put("status", rs.getInt("status"));
        fields.put("method", rs.getString("method"));
        fields.put("path", rs.getString("path"));
        String ip = rs.getString("client_ip");
        if (ip != null) fields.put("client_ip", ip);
        return fields;
    }

    private Map<String, Object> requestRow(ResultSet rs, int index) throws SQLException {
        return Map.of(
                "id", rs.getLong("id"),
                "project_id", rs.getString("project_id"),
                "instance_id", rs.getString("instance_id"),
                "project_name", rs.getString("project_name"),
                "instance_name", rs.getString("instance_name"),
                "received_at", rs.getTimestamp("received_at").toInstant().toString(),
                "payload", payload(rs));
    }

    // 페이지 이동 중 들어온 요청은 제외하고, 차트에 표시한 시각과 ID 범위에서만 조회한다.
    @GetMapping("/api/v1/xlog/rows")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> rows(
            @RequestParam(name = "project") String project,
            @RequestParam(name = "instance") String instance,
            @RequestParam(name = "ids", defaultValue = "") String ids,
            @RequestParam(name = "fromMs", defaultValue = "0") long fromMs,
            @RequestParam(name = "toMs", required = false) Long toMs,
            @RequestParam(name = "maxId", defaultValue = "0") long maxId,
            @RequestParam(name = "path", defaultValue = "") String path,
            @RequestParam(name = "search", defaultValue = "") String search,
            @RequestParam(name = "errorsOnly", defaultValue = "false") boolean errorsOnly,
            @RequestParam(name = "slow", defaultValue = "false") boolean slow,
            @RequestParam(name = "sort", defaultValue = "started_at") String sort,
            @RequestParam(name = "asc", defaultValue = "false") boolean asc,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        if (project.isBlank()
                || instance.isBlank()
                || path.length() > 200
                || search.length() > 200
                || page < 0
                || (size != 20 && size != 50 && size != 100)
                || (!sort.equals("started_at") && !sort.equals("duration_ms"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_XLOG_FILTER");
        }
        String sql = ROWS + scope() + " and e.project_id = ? and e.instance_id = ?";
        List<Object> args = new ArrayList<>(List.of(project, instance));
        if (!ids.isEmpty()) {
            if (!ids.matches("[1-9][0-9]{0,18}(,[1-9][0-9]{0,18}){0,5}")) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_XLOG_FILTER");
            }
            String[] keys = ids.split(",");
            try {
                for (String key : keys) {
                    args.add(Long.parseLong(key));
                }
            } catch (NumberFormatException invalidId) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_XLOG_FILTER");
            }
            sql += " and e.id in (" + String.join(",", Collections.nCopies(keys.length, "?")) + ")";
            return db.query(sql, this::requestRow, args.toArray());
        }
        if (fromMs <= 0 || maxId <= 0 || (toMs != null && toMs < fromMs)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_XLOG_FILTER");
        }
        sql += " and e.id <= ? and e.started_at >= ?";
        args.add(maxId);
        args.add(fromMs);
        if (toMs != null) {
            sql += " and e.started_at <= ?";
            args.add(toMs);
        }
        if (!path.isEmpty()) {
            sql += " and strpos(e.path, ?) > 0";
            args.add(path);
        }
        sql += searchCondition(search, args);
        if (errorsOnly) {
            sql += " and e.status >= 400";
        }
        if (slow) {
            sql += " and e.duration_ms > 1000";
        }
        String order = sort.equals("started_at") ? "e.started_at" : "e.duration_ms";
        sql += " order by " + order + (asc ? " asc" : " desc") + ", e.id desc limit ? offset ?";
        args.add(size);
        args.add((long) page * size);
        return db.query(sql, this::requestRow, args.toArray());
    }
}
