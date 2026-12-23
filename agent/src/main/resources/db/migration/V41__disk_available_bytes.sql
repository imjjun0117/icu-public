-- 이전 Collector의 used_bytes에는 예약 공간이 포함되므로 과거 사용량을 추정해 덮어쓰지 않는다.
alter table disk_latest add column available_bytes bigint check (available_bytes >= 0);
alter table disk_samples add column available_bytes bigint check (available_bytes >= 0);
