create table registration_requests (
    id bigint generated always as identity primary key
    ,username varchar(80) not null unique
    ,name varchar(80) not null
    ,email varchar(254) not null
    ,password_hash varchar(100) not null
    ,status varchar(16) not null default 'PENDING'
        check (status in ('PENDING', 'APPROVED', 'REJECTED'))
    ,created_at timestamptz not null default now()
    ,updated_at timestamptz not null default now()
    ,reviewed_at timestamptz
    ,reviewed_by varchar(80)
    ,rejection_reason varchar(500)
);

create index registration_requests_status_created_idx
    on registration_requests (status, created_at desc, id desc);

-- 관리자 심사 결과만 기록하고 비밀번호 해시는 이력에서 제외
create trigger registration_requests_audit
    after insert or update or delete on registration_requests
    for each row execute function hermes_audit_configuration(
        'id', 'username', 'status', 'reviewed_by', 'rejection_reason'
    );
