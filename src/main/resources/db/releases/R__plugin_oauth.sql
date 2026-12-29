-- OAuth grants for MCP are separate from third-party sign-in identities.
CREATE TABLE IF NOT EXISTS sys_plugin_oauth (
    provider VARCHAR(32) PRIMARY KEY,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    reuse_login BOOLEAN NOT NULL DEFAULT FALSE,
    client_id VARCHAR(512),
    client_secret TEXT,
    tenant_id VARCHAR(36),
    redirect_uri VARCHAR(2048),
    scope VARCHAR(2048),
    updated_by BIGINT,
    update_time TIMESTAMP NOT NULL DEFAULT NOW()
);
