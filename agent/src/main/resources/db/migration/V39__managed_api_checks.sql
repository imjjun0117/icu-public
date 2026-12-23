-- 인스턴스의 허용 주소는 프로젝트 관리 권한으로만 변경한다.
alter table instances add column api_origins jsonb not null default '[]'::jsonb;
alter table check_definitions
    add column api_request jsonb,
    add column api_secret bytea,
    add column api_iv bytea,
    add column api_revision integer not null default 0;

insert into app_menus(menu_id,label,route,sort_order)
values ('settings_apis','설정 · API 관리','/settings/apis',92);

insert into role_menu_permissions(role,menu_id,can_read,can_write)
select role_id,'settings_apis',base_role='ADMIN',base_role='ADMIN' from app_roles;

drop trigger audit_instances on instances;
create trigger audit_instances after insert or update or delete on instances for each row
    execute function hermes_audit_configuration(
        'project_id','instance_id','display_name','environment','agent_base_url',
        'api_checks_enabled','poll_interval_seconds','enabled','transport_mode',
        'xlog_enabled','xlog_exclusions','xlog_keep_errors','api_origins');
drop trigger audit_checks on check_definitions;
create trigger audit_checks after insert or update or delete on check_definitions for each row
    execute function hermes_audit_configuration('project_id','instance_id','check_id','name',
        'category','direction','enabled','monitoring_enabled','automatic_enabled',
        'check_interval_seconds','api_revision');
