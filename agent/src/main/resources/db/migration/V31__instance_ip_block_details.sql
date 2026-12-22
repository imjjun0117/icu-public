ALTER TABLE instances
    ADD COLUMN ip_block_details jsonb NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(ip_block_details) = 'object');
