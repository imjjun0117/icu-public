create index collector_events_xlog_scope_time
    on collector_events(project_id, instance_id, ((payload->>'started_at')::bigint))
    where kind = 'XLOG';
create index collector_events_xlog_time
    on collector_events(((payload->>'started_at')::bigint)) where kind = 'XLOG';
create index collector_events_retention on collector_events(received_at, id);
