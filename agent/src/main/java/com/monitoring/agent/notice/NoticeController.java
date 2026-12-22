package com.monitoring.agent.notice;

import com.monitoring.agent.web.ApiPage;
import com.monitoring.agent.web.PageQuery;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/v1/notices")
final class NoticeController {
    private final JdbcTemplate db;
    private final ObjectMapper json;

    NoticeController(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    record Notice(long id, String title, LocalDate publishedOn, boolean isNew) {}

    record Detail(
            String title,
            LocalDate publishedOn,
            String sourceUrl,
            String bodyHtml,
            JsonNode attachments) {}

    @GetMapping
    ApiPage<Notice> list(
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "50") int size,
            @RequestParam(name = "keyword", defaultValue = "") String keyword,
            @RequestParam(name = "start", required = false) LocalDate start,
            @RequestParam(name = "end", required = false) LocalDate end,
            @RequestParam(name = "sort", defaultValue = "date,desc") String sort,
            @RequestParam(name = "newOnly", defaultValue = "false") boolean newOnly,
            @RequestParam(name = "ids", required = false) List<Long> ids) {
        var query = PageQuery.of(page, size, sort, Map.of("date", "published_on"));
        if (keyword.length() > 200
                || (ids != null
                        && (ids.isEmpty() || ids.size() > 200
                                || ids.stream().anyMatch(id -> id == null || id < 1)))
                || (start != null && end != null && end.isBefore(start))
                || page > Integer.MAX_VALUE / size) {
            throw new IllegalArgumentException("NOTICE_FILTER_INVALID");
        }
        StringBuilder from = new StringBuilder(" from security_notices where true");
        var args = new ArrayList<>();
        LocalDate today = LocalDate.now(NoticeCollector.SEOUL);
        LocalDate since = today.minusDays(2);
        if (newOnly) {
            from.append(" and published_on between ? and ?");
            args.add(since);
            args.add(today);
        }
        if (ids != null) {
            from.append(" and notice_id in (")
                    .append(String.join(",", Collections.nCopies(ids.size(), "?")))
                    .append(")");
            args.addAll(ids);
        }
        if (!keyword.isBlank()) {
            from.append(
                    " and (strpos(lower(title), lower(?)) > 0"
                            + " or strpos(lower(body_text), lower(?)) > 0)");
            args.add(keyword.strip());
            args.add(keyword.strip());
        }
        if (start != null) {
            from.append(" and published_on >= ?");
            args.add(start);
        }
        if (end != null) {
            from.append(" and published_on <= ?");
            args.add(end);
        }
        long total = db.queryForObject("select count(*)" + from, Long.class, args.toArray());
        args.add(size);
        args.add(query.offset());
        var items =
                db.query(
                        """
                select
                    notice_id
                    ,title
                    ,published_on
                """
                                + from
                                + " order by "
                                + query.orderBy()
                                + ", notice_id desc limit ? offset ?",
                        (rs, index) -> {
                            LocalDate date = rs.getObject("published_on", LocalDate.class);
                            return new Notice(
                                    rs.getLong("notice_id"),
                                    rs.getString("title"),
                                    date,
                                    !date.isAfter(today) && !date.isBefore(since));
                        },
                        args.toArray());
        return new ApiPage<>(items, page, size, total);
    }

    @GetMapping("/{id}")
    Detail detail(@PathVariable("id") long id) {
        return db.queryForObject(
                """
                select
                    title
                    ,published_on
                    ,body_html
                    ,attachments
                from security_notices
                where notice_id = ?
                """,
                (rs, index) ->
                        new Detail(
                                rs.getString("title"),
                                rs.getObject("published_on", LocalDate.class),
                                KisaClient.sourceUrl(id),
                                rs.getString("body_html"),
                                json.readTree(rs.getString("attachments"))),
                id);
    }
}
