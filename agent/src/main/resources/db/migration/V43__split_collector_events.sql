-- 이관 중 기존 프로세스의 쓰기가 복사 시점과 DROP 사이에 끼어들지 않게 한다.
lock table collector_events in access exclusive mode;

create table xlog_events (
    id bigint generated always as identity primary key,
    project_id varchar(64) not null,
    instance_id varchar(64) not null,
    received_at timestamptz not null default now(),
    started_at bigint not null,
    duration_ms bigint not null,
    status smallint not null,
    method varchar(16) not null,
    path text not null,
    client_ip varchar(64),
    foreign key(project_id, instance_id) references instances(project_id, instance_id) on delete cascade
);

create table log_events (
    id bigint generated always as identity primary key,
    project_id varchar(64) not null,
    instance_id varchar(64) not null,
    incident_id bigint references incidents(incident_id) on delete cascade,
    log_id bigint,
    source_name varchar(120),
    requested_at timestamptz not null default now(),
    retry_at timestamptz,
    received_at timestamptz,
    payload jsonb,
    unique(incident_id, log_id),
    foreign key(project_id, instance_id) references instances(project_id, instance_id) on delete cascade,
    check ((received_at is null) = (payload is null)),
    check (retry_at is null or (incident_id is not null and log_id is not null and received_at is null))
);

insert into xlog_events(id,project_id,instance_id,received_at,started_at,duration_ms,status,method,path,client_ip)
overriding system value
select id,project_id,instance_id,received_at,(payload->>'started_at')::bigint,
       (payload->>'duration_ms')::bigint,(payload->>'status')::smallint,
       payload->>'method',payload->>'path',payload->>'client_ip'
from collector_events where kind='XLOG' order by id;

insert into log_events(id,project_id,instance_id,requested_at,retry_at,received_at,payload)
overriding system value
select id,project_id,instance_id,received_at,null,received_at,payload
from collector_events where kind='LOG';

select setval('xlog_events_id_seq', coalesce(max(id),0)+1, false) from xlog_events;
select setval('log_events_id_seq', coalesce(max(id),0)+1, false) from log_events;
create index xlog_events_lookup on xlog_events(project_id,instance_id,id desc);
create index xlog_events_scope_time on xlog_events(project_id,instance_id,started_at);
create index xlog_events_time on xlog_events(started_at);
create index xlog_events_retention on xlog_events(received_at,id);
create index log_events_lookup on log_events(project_id,instance_id,id desc);
create index log_events_pending on log_events(retry_at,id) where retry_at is not null;
drop table collector_events;
