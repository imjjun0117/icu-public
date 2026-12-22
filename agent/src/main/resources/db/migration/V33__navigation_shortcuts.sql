-- 기존 화면만 경로를 소유한다. 바로가기는 원본 메뉴의 경로와 접근 범위를 따른다.
alter table app_menus
    alter column route drop not null,
    add column parent_id varchar(32) references app_menus(menu_id),
    add column target_id varchar(32) references app_menus(menu_id),
    add constraint menu_route_kind check ((route is null) = (left(menu_id, 4) = 'nav_'));

create trigger audit_menu_create after insert on app_menus for each row
    execute function audit_menu_configuration();
