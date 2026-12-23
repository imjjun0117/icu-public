alter table instances
    add column collector_runtime text not null default 'LEGACY' check (collector_runtime in ('LEGACY','BOOT2','BOOT3')),
    add column collector_version text,
    add column collector_checks jsonb not null default '[]',
    add column db_check_enabled boolean not null default true,
    add column db_check_minutes integer not null default 1 check (db_check_minutes between 1 and 1440),
    add column db_timeout_seconds integer not null default 3 check (db_timeout_seconds between 1 and 30);

alter table db_pool_latest add column connection_state text, add column connection_checked_at timestamptz;

update app_menus set label='점검 현황' where menu_id='api' and label='API 모니터링';
update app_menus set label='설정 · 점검 관리' where menu_id='settings_apis' and label='설정 · API 관리';

drop trigger audit_instances on instances;
create trigger audit_instances after insert or update or delete on instances for each row
    execute function hermes_audit_configuration(
        'project_id','instance_id','display_name','environment','agent_base_url',
        'api_checks_enabled','poll_interval_seconds','enabled','transport_mode',
        'xlog_enabled','xlog_exclusions','xlog_keep_errors','api_origins','collector_runtime','db_check_enabled','db_check_minutes','db_timeout_seconds');
