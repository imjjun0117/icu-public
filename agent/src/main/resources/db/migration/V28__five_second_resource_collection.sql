ALTER TABLE instances DROP CONSTRAINT instances_poll_interval_seconds_check;
ALTER TABLE instances ADD CONSTRAINT instances_poll_interval_seconds_check
    CHECK (poll_interval_seconds >= 5);
ALTER TABLE instances ALTER COLUMN poll_interval_seconds SET DEFAULT 5;
