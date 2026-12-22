package com.monitoring.agent.metric;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.LongSupplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
public final class HistoryRollupJob implements DisposableBean {
    private static final Logger LOG = LoggerFactory.getLogger(HistoryRollupJob.class);
    private static final ZoneId KST = ZoneId.of("Asia/Seoul");
    private final JdbcTemplate db;
    private final TransactionTemplate transaction;
    private final ExecutorService worker =
            Executors.newSingleThreadExecutor(Thread.ofPlatform().name("history-rollup").factory());
    private Future<?> running;
    private volatile LocalDate completed;

    HistoryRollupJob(JdbcTemplate db, TransactionTemplate transaction) {
        this.db = db;
        this.transaction = transaction;
    }

    // 03시에 대상 날짜가 바뀐다. 재시작·실패 시에도 다음 10분 주기에 남은 구간부터 진행한다.
    @Scheduled(cron = "0 */10 * * * *", zone = "Asia/Seoul")
    public synchronized void schedule() {
        LocalDate day = batchDay(ZonedDateTime.now(KST));
        if (day.equals(completed) || (running != null && !running.isDone())) {
            return;
        }
        running = worker.submit(() -> {
            try {
                compact(day);
                completed = day;
            } catch (RuntimeException error) {
                LOG.error("Resource rollup failed day={}", day, error);
            }
        });
    }

    static LocalDate batchDay(ZonedDateTime now) {
        return now.withZoneSameInstant(KST).minusHours(3).toLocalDate();
    }

    @Override
    public void destroy() {
        worker.shutdownNow();
    }

    void compact(LocalDate day) {
        Timestamp rawCutoff = midnight(day.minusDays(7));
        Timestamp dailyCutoff = midnight(day.minusDays(30));
        for (ResourceHistory source : ResourceHistory.values()) {
            long rows = drain(() -> halfHours(source, rawCutoff));
            long released = drain(() -> releaseFalsePositives(source));
            LOG.info("Resource rollup table={} samples={} released={}", source.table, rows, released);
        }
        LOG.info("Daily resource rollup samples={}", drain(() -> daily(dailyCutoff)));
    }

    private static Timestamp midnight(LocalDate day) {
        return Timestamp.from(day.atStartOfDay(KST).toInstant());
    }

    private long drain(LongSupplier batch) {
        long total = 0;
        while (!Thread.currentThread().isInterrupted()) {
            long rows = transaction.execute(status -> {
                if (!Boolean.TRUE.equals(db.queryForObject(
                        "select pg_try_advisory_xact_lock(739714, 37)", Boolean.class))) {
                    throw new IllegalStateException("Resource rollup already running");
                }
                return batch.getAsLong();
            });
            if (rows == 0) {
                return total;
            }
            total += rows;
        }
        throw new IllegalStateException("Resource rollup interrupted");
    }

    // 같은 인스턴스의 다른 장애와 겹치면 오탐으로 처리해도 원본을 보존한다.
    private static final String PROTECTED = """
            exists (select 1 from incidents i
                where i.project_id = s.project_id and i.instance_id = s.instance_id
                  and i.resolution is distinct from 'FALSE_POSITIVE'
                  and i.opened_at between s.sampled_at - interval '15 minutes'
                                      and s.sampled_at + interval '15 minutes')
            """;

    private int releaseFalsePositives(ResourceHistory source) {
        return db.update("""
                delete from %1$s where ctid in (
                    select s.ctid from incidents f join %1$s s using(project_id,instance_id)
                    where f.resolution = 'FALSE_POSITIVE' and s.rolled_up
                      and s.sampled_at between f.opened_at - interval '15 minutes'
                                           and f.opened_at + interval '15 minutes'
                      and not %2$s
                    limit 10000)
                """.formatted(source.table, PROTECTED));
    }

    // 한 시간씩 커밋한다. 집계에 포함한 원본 수와 삭제·보호한 행 수가 다르면 롤백한다.
    private long halfHours(ResourceHistory source, Timestamp cutoff) {
        String table = source.table;
        Timestamp start = db.queryForObject(
                "select date_trunc('hour', min(sampled_at), 'Asia/Seoul') from " + table
                        + " where not rolled_up and sampled_at < ?", Timestamp.class, cutoff);
        if (start == null) {
            return 0;
        }
        Timestamp end = Timestamp.from(start.toInstant().plusSeconds(3600));
        String range = "not rolled_up and sampled_at >= ? and sampled_at < ?";
        String input = """
                select project_id, instance_id, '%s' as source_table, %s as subject_id,
                       date_bin(interval '30 minutes', sampled_at, timestamptz '2000-01-01 00:00+09') as bucket,
                       metric, count(*) as samples, count(value) as n, sum(value) as total,
                       min(value) as low, max(value) as high,
                       (array_agg(sampled_at order by value desc, sampled_at)
                           filter (where value is not null))[1] as peak
                from %s cross join lateral (values %s) as metrics(metric,value)
                where %s
                group by project_id, instance_id, subject_id, bucket, metric
                """.formatted(table, source.subject == null ? "''::text" : source.subject,
                        table, source.metricValues(), range);
        long saved = save(input, 30, start, end);
        int protectedRows = db.update("update " + table + " s set rolled_up=true where "
                + range + " and " + PROTECTED, start, end);
        int deleted = db.update("delete from " + table + " where " + range, start, end);
        verify(saved, (long) protectedRows + deleted);
        return saved;
    }

    // 표본 수가 다른 구간과 미수집 값을 고려해 지표별 합계와 유효 건수로 재집계한다.
    private long daily(Timestamp cutoff) {
        Timestamp start = db.queryForObject("""
                select date_trunc('day', min(sampled_at), 'Asia/Seoul')
                from resource_rollups where minutes=30 and sampled_at < ?
                """, Timestamp.class, cutoff);
        if (start == null) {
            return 0;
        }
        Timestamp end = Timestamp.from(start.toInstant().plusSeconds(86400));
        String input = """
                select project_id, instance_id, source_table, subject_id,
                       date_trunc('day', sampled_at, 'Asia/Seoul') as bucket,
                       metric, sum(sample_count) as samples, sum((v->>'count')::bigint) as n,
                       sum((v->>'sum')::numeric) as total, min((v->>'min')::numeric) as low,
                       max((v->>'max')::numeric) as high,
                       (array_agg((v->>'max_at')::timestamptz
                           order by (v->>'max')::numeric desc nulls last, sampled_at))[1] as peak
                from resource_rollups cross join lateral jsonb_each(stats) as metrics(metric,v)
                where minutes=30 and sampled_at >= ? and sampled_at < ?
                group by project_id, instance_id, source_table, subject_id, bucket, metric
                """;
        long saved = save(input, 1440, start, end);
        long removed = db.queryForObject("""
                with removed as (
                    delete from resource_rollups where minutes=30 and sampled_at >= ? and sampled_at < ?
                    returning sample_count
                ) select coalesce(sum(sample_count),0) from removed
                """, Long.class, start, end);
        verify(saved, removed);
        return saved;
    }

    private long save(String input, int minutes, Timestamp start, Timestamp end) {
        return db.queryForObject("""
                with measured as (%s), saved as (
                    insert into resource_rollups(project_id,instance_id,source_table,subject_id,
                            sampled_at,minutes,sample_count,stats)
                    select project_id,instance_id,source_table,subject_id,bucket,?,max(samples),
                           jsonb_object_agg(metric, jsonb_build_object(
                               'avg',total / nullif(n,0),'min',low,'max',high,'max_at',peak,
                               'sum',total,'count',n))
                    from measured group by project_id,instance_id,source_table,subject_id,bucket
                    returning sample_count
                ) select coalesce(sum(sample_count),0) from saved
                """.formatted(input), Long.class, start, end, minutes);
    }

    private static void verify(long saved, long processed) {
        if (saved == 0 || saved != processed) {
            throw new IllegalStateException("Rollup count mismatch: " + saved + " / " + processed);
        }
    }
}
