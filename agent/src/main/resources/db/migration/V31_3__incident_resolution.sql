-- 수집 상태의 복구와 담당자의 처리 결과는 독립적으로 보존한다.
alter table incidents
    add column resolution varchar(20) check (resolution in ('RESOLVED','FALSE_POSITIVE')),
    add column resolved_by varchar(100),
    add column resolved_at timestamptz,
    add column resolution_note text,
    add constraint incident_resolution_complete check (
        num_nonnulls(resolution, resolved_by, resolved_at, resolution_note) in (0,4)
    );

create index incidents_instance_time on incidents(project_id, instance_id, opened_at desc, incident_id desc);
