package com.monitoring.agent.notice;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.monitoring.agent.security.MenuAccess;
import java.io.IOException;
import java.time.LocalDate;
import java.util.List;
import org.flywaydb.core.Flyway;
import org.jsoup.Jsoup;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.ObjectMapper;

@Testcontainers
class NoticePostgresTest {
    @Container
    static final PostgreSQLContainer<?> postgres =
            new PostgreSQLContainer<>("postgres:17.11-bookworm");

    @Test
    void collectsOnceRetriesMissingBodiesAndRefreshesAfterThreeAm() throws IOException {
        var source =
                new DriverManagerDataSource(
                        postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
        var db = new JdbcTemplate(source);
        var client = mock(KisaClient.class);
        var json = new ObjectMapper();
        var collector = new NoticeCollector(db, client, json);
        var controller = new NoticeController(db, json);
        var day = LocalDate.of(2026, 12, 15);
        var first = day.atTime(12, 0).atZone(NoticeCollector.SEOUL);
        var entry = new KisaClient.Entry(81, "Oracle", day);
        var before = new KisaClient.Entry(80, "old", day.minusDays(1));
        var initial = new KisaClient.Detail("<p>DB patch</p>", "DB patch", List.of());
        var updated =
                new KisaClient.Detail(
                        "<p>revised</p>",
                        "revised",
                        List.of(
                                new KisaClient.Attachment(
                                        "file.pdf", KisaClient.SITE + "/file.pdf")));
        when(client.feed()).thenReturn(List.of(entry, before, entry));
        when(client.detail(81)).thenThrow(new IOException()).thenReturn(initial, updated);

        collector.collect(first);
        assertEquals(1, controller.list(0, 20, "", null, null, "date,desc", false, null).total());
        assertNull(controller.detail(81).bodyHtml());
        assertTrue(controller.detail(81).sourceUrl().endsWith("nttId=81"));
        when(client.feed()).thenReturn(List.of());
        collector.collect(first.plusHours(1));
        assertEquals(1, controller.list(0, 20, "PATCH", day, day, "date,desc", false, null).total());
        assertEquals(0, controller.list(0, 20, "", day.plusDays(1), null, "date,desc", false, null).total());
        assertEquals(0, controller.list(0, 20, "%", null, null, "date,desc", false, null).total());
        when(client.feed()).thenReturn(List.of(entry));
        collector.collect(first.plusHours(14));
        assertEquals(initial.html(), controller.detail(81).bodyHtml());
        collector.collect(first.plusHours(15));
        collector.collect(first.plusHours(16));
        assertEquals(updated.html(), controller.detail(81).bodyHtml());
        assertEquals("file.pdf", controller.detail(81).attachments().get(0).get("name").asString());
        verify(client, times(3)).detail(81);
        verify(client, never()).detail(80);
        collector.collect(first.plusDays(2));
        assertEquals(updated.html(), controller.detail(81).bodyHtml());
        assertThrows(
                IllegalArgumentException.class,
                () -> controller.list(0, 20, "", day, day.minusDays(1), "date,desc", false, null));
        db.update(
                """
                insert into security_notices(notice_id, title, published_on)
                values
                    (82, 'badge', (now() at time zone 'Asia/Seoul')::date - 2)
                    ,(83, 'badge', (now() at time zone 'Asia/Seoul')::date - 3)
                """);
        var badges = controller.list(0, 20, "badge", null, null, "date,desc", false, null).items();
        assertTrue(badges.getFirst().isNew());
        assertFalse(badges.getLast().isNew());

        assertEquals(1, controller.list(0, 20, "badge", null, null, "date,desc", true, null).total());
        var saved = controller.list(0, 1, "badge", null, null, "date,asc", false, List.of(82L, 83L));
        assertEquals(2, saved.total());
        assertEquals(83L, saved.items().getFirst().id());
        assertEquals(0, controller.list(0, 20, "badge", null, null, "date,desc", true, List.of(83L)).total());

        var access = new MenuAccess(db);
        assertTrue(access.allowed("/api/v1/notices", "OPERATOR", false));
        db.update(
                "update role_menu_permissions set can_read = false, can_write = false where menu_id = 'notices' and role = 'OPERATOR'");
        assertFalse(access.allowed("/api/v1/notices/81", "OPERATOR", false));
    }

    @Test
    void parsesCdataAndKeepsOnlySafeMarkupAndKisaFileLinks() throws IOException {
        var entries =
                KisaClient.parseFeed(
                        """
                <rss><channel><item>
                <title><![CDATA[ Oracle ]]></title>
                <link><![CDATA[ https://www.boho.or.kr/kr/bbs/view.do?bbsId=B0000133&nttId=81 ]]></link>
                <pubDate><![CDATA[ 2026-12-15 ]]></pubDate></item></channel></rss>
                """);
        assertEquals(
                List.of(new KisaClient.Entry(81, "Oracle", LocalDate.of(2026, 12, 15))), entries);
        var page =
                Jsoup.parse(
                        """
                <a onclick="fileDown('file_1','2','B0000133')"><span>file.pdf</span></a>
                <div class="content_html">
                  <script>alert(1)</script><a href="javascript:bad()">bad</a>
                  <table><tr><td rowspan="2" style="color:red">Version</td></tr></table>
                  <img src="data:image/png;base64,AAAA" onerror="bad()">
                  <img src="data:image/svg+xml,xyz"><img src="https://other.invalid/tracker">
                  <a href="https://example.org/">link</a>
                </div>
                """,
                        KisaClient.SITE);
        var detail = KisaClient.parseDetail(page);
        assertEquals(1, detail.attachments().size());
        assertTrue(
                detail.attachments().getFirst().url().endsWith("file_1&fileSn=2&bbsId=B0000133"));
        assertTrue(detail.text().contains("Version"));
        var html = Jsoup.parse(detail.html());
        assertEquals(1, html.select("img").size());
        assertEquals(1, html.select("table td[rowspan]").size());
        assertEquals(1, html.select("a[href]").size());
        assertTrue(html.select("script, [style], [onerror]").isEmpty());
        assertThrows(
                IOException.class, () -> KisaClient.parseDetail(Jsoup.parse("<h1>Error</h1>")));
    }
}
