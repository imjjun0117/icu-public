-- 기존 바로가기는 동일한 프로젝트 권한을 적용하는 점검 현황으로 연결한다.
update app_menus set target_id='api' where target_id='settings_apis';
update app_menus set parent_id=null where parent_id='settings_apis';
delete from role_menu_permissions where menu_id='settings_apis';
delete from app_menus where menu_id='settings_apis';

create table check_response_bodies (
    project_id varchar(64) not null,
    instance_id varchar(64) not null,
    check_id varchar(64) not null,
    checked_at timestamptz not null,
    failed boolean not null,
    body text not null check (octet_length(body)<=32768),
    truncated boolean not null,
    primary key(project_id,instance_id,check_id,checked_at),
    foreign key(project_id,instance_id,check_id) references check_definitions on delete cascade
);
create unique index check_response_one_success on check_response_bodies(project_id,instance_id,check_id) where not failed;
create index check_response_expiry on check_response_bodies(checked_at) where failed;
