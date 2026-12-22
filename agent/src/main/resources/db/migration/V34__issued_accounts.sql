ALTER TABLE app_users
    ADD COLUMN name varchar(80),
    ADD COLUMN email varchar(254),
    ADD COLUMN password_state varchar(16) NOT NULL DEFAULT 'PERMANENT'
        CHECK (password_state IN ('PERMANENT', 'TEMPORARY', 'CHANGING'));

-- 승인 이력이 있는 기존 계정의 프로필만 이관한다.
UPDATE app_users u SET name=r.name, email=r.email
FROM registration_requests r
WHERE r.username=u.username AND r.status='APPROVED';
