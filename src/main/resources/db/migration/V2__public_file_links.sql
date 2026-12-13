ALTER TABLE sys_storage_setting
    ADD COLUMN IF NOT EXISTS public_file_expiry_seconds INTEGER NOT NULL DEFAULT 86400;
