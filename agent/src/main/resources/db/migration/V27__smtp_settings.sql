-- 전역 SMTP 설정. 접속 비밀번호는 암호문과 IV만 보관
create table smtp_settings (
    singleton boolean primary key default true check (singleton)
    ,host varchar(253) not null
    ,port integer not null check (port between 1 and 65535)
    ,security varchar(16) not null check (security in ('NONE', 'STARTTLS', 'SSL'))
    ,authentication boolean not null
    ,username varchar(254) not null default ''
    ,password_ciphertext bytea
    ,password_iv bytea
    ,sender_email varchar(254) not null
    ,sender_name varchar(100) not null default ''
    ,enabled boolean not null default false
    ,updated_at timestamptz not null default now()
    ,check ((password_ciphertext is null) = (password_iv is null))
);

create trigger audit_smtp_settings
    after insert or update or delete on smtp_settings
    for each row execute function hermes_audit_configuration(
        'host', 'port', 'security', 'authentication', 'username',
        'sender_email', 'sender_name', 'enabled'
    );

insert into app_menus(menu_id, label, route, sort_order)
values ('settings_smtp', '설정 · SMTP 설정', '/settings/smtp', 95);

insert into role_menu_permissions(role, menu_id, can_read, can_write)
select
    role_id
    ,'settings_smtp'
    ,base_role = 'ADMIN'
    ,base_role = 'ADMIN'
from app_roles;
