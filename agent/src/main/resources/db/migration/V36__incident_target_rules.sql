alter table instance_incident_rules
    add column mail jsonb not null default '[]',
    add column mail_since timestamptz not null default now();

-- 주소를 감사 로그에 복사하지 않고 메일만 바뀐 경우에도 변경자를 기록한다.
create trigger audit_resource_mail after update on instance_incident_rules
    for each row when (old.mail is distinct from new.mail and old.changed_at=new.changed_at)
    execute function hermes_audit_configuration('project_id','instance_id','metric_key','enabled','revision');

-- 수집한 원래 상태와 대시보드의 응답 시간 판정을 구분한다.
alter table check_result_samples add column check_status varchar(10);

create table incident_target_rules (
    project_id varchar(64) not null references projects on delete cascade,
    instance_id varchar(64),
    check_id varchar(64),
    certificate_target_id bigint unique references certificate_targets on delete cascade,
    enabled boolean not null,
    failures integer check (failures between 1 and 10),
    latency_ms integer check (latency_ms between 1 and 600000),
    slow_count integer check (slow_count between 1 and 10),
    expiry_days integer check (expiry_days between 0 and 365),
    mail jsonb not null default '[]',
    revision integer not null default 1,
    changed_at timestamptz not null default now(),
    mail_since timestamptz not null default now(),
    unique(project_id, instance_id, check_id),
    foreign key(project_id, instance_id, check_id) references check_definitions on delete cascade,
    check ((check_id is null) = (instance_id is null)),
    check (num_nonnulls(check_id,certificate_target_id)=1)
);

-- 인증서 대상을 다른 프로젝트나 호스트로 변경할 때 기존 수신자를 이관하지 않는다.
create function reset_certificate_rule() returns trigger language plpgsql as $$
begin
    delete from incident_target_rules where certificate_target_id=old.certificate_target_id;
    return new;
end $$;
create trigger reset_certificate_rule before update on certificate_targets
    for each row when ((old.project_id,old.hostname,old.port,old.sni_hostname)
        is distinct from (new.project_id,new.hostname,new.port,new.sni_hostname))
    execute function reset_certificate_rule();

create trigger audit_incident_target_rules after insert or update or delete on incident_target_rules
    for each row execute function hermes_audit_configuration(
        'project_id','instance_id','check_id','certificate_target_id','enabled','failures',
        'latency_ms','slow_count','expiry_days','revision'
    );

-- 인증서는 최신 한 건만 보존하므로 실제 점검 시각별로 최근 열 번의 검증 결과만 저장한다.
create table certificate_rule_samples (
    certificate_target_id bigint references incident_target_rules(certificate_target_id) on delete cascade,
    checked_at timestamptz not null,
    failed boolean not null,
    primary key(certificate_target_id,checked_at)
);
create function record_certificate_rule_sample() returns trigger language plpgsql as $$
begin
    insert into certificate_rule_samples
        select new.certificate_target_id,new.checked_at,
            new.chain_valid is not true or new.hostname_valid is not true or new.days_remaining is null
            or lower(coalesce(new.signature_algorithm,'')) like '%sha1%'
        from incident_target_rules where certificate_target_id=new.certificate_target_id and enabled
        on conflict do nothing;
    delete from certificate_rule_samples where certificate_target_id=new.certificate_target_id
        and checked_at < (select checked_at from certificate_rule_samples
            where certificate_target_id=new.certificate_target_id order by checked_at desc offset 9 limit 1);
    return new;
end $$;
create trigger record_certificate_rule_sample after insert or update on certificate_latest
    for each row when (new.checked_at is not null) execute function record_certificate_rule_sample();

create table incident_mail_delivery (
    event_key text not null,
    mail_type varchar(12) not null,
    recipient varchar(254) not null,
    attempted_at timestamptz not null default now(),
    sent boolean not null default false,
    primary key(event_key,mail_type,recipient)
);
