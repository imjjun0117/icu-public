-- 기존 자원 조회 권한 키를 유지하고 기본 탐색 이름·경로만 변경
update app_menus
set label = '자원 현황'
where
    menu_id = 'projects'
    and label = '프로젝트';

update app_menus
set route = '/resources'
where
    menu_id = 'projects'
    and route = '/projects';
