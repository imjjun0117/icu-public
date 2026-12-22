-- 배정 계정이 있으면 외래 키와 이력을 유지하되 로그인과 메뉴 접근은 중단한다.
delete from app_roles
where role_id = 'VIEWER' and not exists (select 1 from app_users where role = 'VIEWER');

update app_roles set enabled = false where role_id = 'VIEWER';
delete from role_menu_permissions where role = 'VIEWER';
