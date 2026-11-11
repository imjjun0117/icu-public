-- 담당자는 메뉴 사용 허용 시 조회와 변경·실행을 함께 허용. 조회자 제한 유지
update role_menu_permissions p
set can_write = p.can_read
from app_roles r
where
    r.role_id = p.role
    and r.base_role = 'OPERATOR'
    and p.can_write is distinct from p.can_read;
