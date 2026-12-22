package com.monitoring.agent.notice;

import java.io.IOException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.Profile;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
@Profile("!e2e")
final class NoticeCollector {
    private static final Logger log = LoggerFactory.getLogger(NoticeCollector.class);
    private static final LocalDate START = LocalDate.of(2026, 12, 15);
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private final JdbcTemplate db;
    private final KisaClient client;
    private final ObjectMapper json;
    private final AtomicBoolean running = new AtomicBoolean();

    NoticeCollector(JdbcTemplate db, KisaClient client, ObjectMapper json) {
        this.db = db;
        this.client = client;
        this.json = json;
    }

    // 원격 응답을 기다리는 동안 다른 관제 작업의 스케줄러를 점유하지 않는다.
    @EventListener(ApplicationReadyEvent.class)
    @Scheduled(cron = "0 0 * * * *", zone = "Asia/Seoul")
    void schedule() {
        if (!running.compareAndSet(false, true)) {
            return;
        }
        Thread.startVirtualThread(
                () -> {
                    try {
                        collect(ZonedDateTime.now(SEOUL));
                    } catch (RuntimeException failure) {
                        log.warn("KISA notice collection failed", failure);
                    } finally {
                        running.set(false);
                    }
                });
    }

    void collect(ZonedDateTime now) {
        List<KisaClient.Entry> entries = List.of();
        try {
            entries =
                    client.feed().stream()
                            .filter(entry -> !entry.publishedOn().isBefore(START))
                            .limit(10)
                            .toList();
        } catch (IOException failure) {
            log.warn("KISA RSS unavailable: {}", failure.getMessage());
        }
        for (var entry : entries) {
            db.update(
                    """
                    insert into security_notices(notice_id, title, published_on)
                    values (?, ?, ?)
                    on conflict (notice_id) do update
                    set title = excluded.title, published_on = excluded.published_on
                    where
                        (security_notices.title, security_notices.published_on)
                        is distinct from (excluded.title, excluded.published_on)
                    """,
                    entry.id(),
                    entry.title(),
                    entry.publishedOn());
        }

        // 새벽 3시 이후 첫 성공 시점에 최신 공지를 다시 확인한다.
        var since = now.minusHours(3).toLocalDate().atTime(3, 0).atZone(SEOUL).toOffsetDateTime();
        var latest = entries.stream().map(KisaClient.Entry::id).toList();
        var due =
                db.queryForList(
                        """
                select notice_id
                from security_notices
                where
                    verified_at is null
                    or (notice_id = any (?::bigint[]) and verified_at < ?)
                order by notice_id desc
                """,
                        Long.class,
                        latest.toArray(Long[]::new),
                        since);
        for (long id : due) {
            try {
                var detail = client.detail(id);
                // 변경되지 않은 대용량 이미지 본문은 다시 저장하지 않는다.
                db.update(
                        """
                        update security_notices n
                        set body_html = case when n.body_html = incoming.html then n.body_html else incoming.html end
                            ,body_text = case when n.body_text = incoming.txt then n.body_text else incoming.txt end
                            ,attachments = case when n.attachments = incoming.files then n.attachments else incoming.files end
                            ,verified_at = ?
                        from (values (?::text, ?::text, ?::jsonb)) as incoming(html, txt, files)
                        where
                            notice_id = ?
                            and (verified_at is null or verified_at < ?)
                        """,
                        now.toOffsetDateTime(),
                        detail.html(),
                        detail.text(),
                        json.writeValueAsString(detail.attachments()),
                        id,
                        since);
            } catch (IOException failure) {
                log.warn("KISA notice {} unavailable: {}", id, failure.getMessage());
            }
        }
    }
}
