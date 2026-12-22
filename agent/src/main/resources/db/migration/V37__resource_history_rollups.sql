-- 장애 상세에서만 쓰는 원본은 집계와 함께 일반 차트에 중복 표시하지 않는다.
alter table instance_metric_samples add column rolled_up boolean not null default false;
alter table disk_samples add column rolled_up boolean not null default false;
alter table db_pool_samples add column rolled_up boolean not null default false;

create table resource_rollups (
    project_id varchar(64) not null,
    instance_id varchar(64) not null,
    source_table text not null check (source_table in
        ('instance_metric_samples', 'disk_samples', 'db_pool_samples')),
    subject_id varchar(64) not null,
    sampled_at timestamptz not null,
    minutes integer not null check (minutes in (30, 1440)),
    sample_count bigint not null check (sample_count > 0),
    stats jsonb not null check (jsonb_typeof(stats) = 'object' and stats <> '{}'::jsonb),
    primary key (project_id, instance_id, source_table, sampled_at, subject_id, minutes),
    foreign key (project_id, instance_id) references instances on delete cascade
);
create index resource_rollups_time on resource_rollups(minutes, sampled_at);
create index resource_rollups_expiry on resource_rollups(sampled_at);

-- 기존 조회 인덱스는 프로젝트·인스턴스가 선두라 전체 기간 정리에 사용할 수 없다.
create index instance_samples_pending on instance_metric_samples(sampled_at) where not rolled_up;
create index disk_samples_pending on disk_samples(sampled_at) where not rolled_up;
create index pool_samples_pending on db_pool_samples(sampled_at) where not rolled_up;
create index instance_samples_time on instance_metric_samples using brin(sampled_at);
create index disk_samples_time on disk_samples using brin(sampled_at);
create index pool_samples_time on db_pool_samples using brin(sampled_at);
create index check_samples_time on check_result_samples(checked_at);
