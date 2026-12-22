ALTER TABLE instances
    ADD COLUMN blocked_ips jsonb NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(blocked_ips) = 'array' AND jsonb_array_length(blocked_ips) <= 100),
    ADD COLUMN ip_block_revision bigint NOT NULL DEFAULT 0;

CREATE TRIGGER audit_instance_ip_blocks AFTER UPDATE OF blocked_ips ON instances FOR EACH ROW
    EXECUTE FUNCTION hermes_audit_configuration('project_id','instance_id','blocked_ips');
