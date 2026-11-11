-- 설정 하위 메뉴별 위임 권한 추가. 기존에 허용된 업무 설정 접근 유지
update app_menus
set route = '/settings'
where menu_id = 'settings';

insert into app_menus(menu_id, label, route, sort_order)
values
    ('settings_projects', '설정 · 프로젝트 관리', '/settings/projects', 91)
    ,('settings_instances', '설정 · 인스턴스 관리', '/settings/instances', 92)
    ,('settings_thresholds', '설정 · 장애 규칙 등록', '/settings/thresholds', 93)
    ,('settings_certificates', '설정 · 인증서 대상 관리', '/settings/certificates', 94);

insert into role_menu_permissions(role, menu_id, can_read, can_write)
select
    r.role_id
    ,m.menu_id
    ,r.base_role = 'ADMIN' or (m.menu_id <> 'settings_projects' and p.can_read)
    ,r.base_role = 'ADMIN' or (
        r.base_role = 'OPERATOR'
        and m.menu_id <> 'settings_projects'
        and p.can_write
    )
from app_roles r
join role_menu_permissions p on p.role = r.role_id and p.menu_id = 'settings'
cross join app_menus m
where m.menu_id like 'settings\_%' escape '\';
