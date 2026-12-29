-- A baseline skips the initial schema. Only adopt an existing Cognia database.
DO $$
BEGIN
    IF to_regclass('sys_site_setting') IS NULL OR to_regclass('sys_metric_event') IS NULL
       OR to_regclass('kb_document') IS NULL THEN
        RAISE EXCEPTION 'Cannot baseline a non-empty schema without the Cognia core tables';
    END IF;
    IF to_regclass('flyway_schema_history') IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM flyway_schema_history
                   WHERE NOT success OR version IS NULL OR version NOT IN ('1','2','3','4','5')) THEN
            RAISE EXCEPTION 'Unexpected legacy Flyway history. Check migrations before adopting the release baseline';
        END IF;
    END IF;
END $$;
