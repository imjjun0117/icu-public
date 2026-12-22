-- 대시보드 표시 임계치와 장애 등록 조건은 별도로 관리한다.
create table instance_incident_rules (
    project_id varchar(64) not null,
    instance_id varchar(64) not null,
    metric_key varchar(32) not null,
    threshold_percent numeric,
    duration_minutes integer not null check (duration_minutes between 1 and 1440),
    enabled boolean not null,
    revision integer not null,
    changed_at timestamptz not null default now(),
    primary key (project_id, instance_id, metric_key),
    foreign key (project_id, instance_id) references instances(project_id, instance_id) on delete cascade,
    check (metric_key in ('SYSTEM_CPU','PHYSICAL_MEMORY','JVM_HEAP','DISK','DB_POOL','COLLECTION')),
    check (case when metric_key='COLLECTION' then threshold_percent is null
          else threshold_percent is not null and threshold_percent between 0.01 and 100 end)
);

create trigger audit_instance_incident_rules
    after insert or update or delete on instance_incident_rules
    for each row execute function hermes_audit_configuration(
        'project_id','instance_id','metric_key','threshold_percent','duration_minutes','enabled'
    );
