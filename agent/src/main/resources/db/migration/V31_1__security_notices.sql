insert into app_menus(menu_id, label, route, sort_order)
values ('notices', '보안공지', '/notices', 45);

insert into role_menu_permissions(role, menu_id, can_read, can_write)
select
    role_id
    ,'notices'
    ,true
    ,base_role <> 'VIEWER'
from app_roles;

create table security_notices (
    notice_id bigint primary key
    ,title text not null
    ,published_on date not null
    ,body_html text
    ,body_text text
    ,attachments jsonb not null default '[]'
    ,verified_at timestamptz
);

create index security_notices_by_date on security_notices(published_on desc, notice_id desc);
