-- Only hashes of bearer credentials are persisted. A grant owns one rotating pair.
CREATE TABLE IF NOT EXISTS sys_mcp_grant (
    id UUID PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
    client_id VARCHAR(64) NOT NULL,
    client_name VARCHAR(100) NOT NULL,
    redirect_uri VARCHAR(2048) NOT NULL,
    resource VARCHAR(2048) NOT NULL,
    scope VARCHAR(256) NOT NULL,
    access_hash VARCHAR(64) NOT NULL UNIQUE,
    access_until TIMESTAMPTZ NOT NULL,
    refresh_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE sys_mcp_grant ADD COLUMN IF NOT EXISTS issued_at TIMESTAMPTZ;
ALTER TABLE sys_mcp_grant ALTER COLUMN issued_at SET DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_mcp_grant_user ON sys_mcp_grant(user_id);
CREATE INDEX IF NOT EXISTS idx_mcp_grant_expiry ON sys_mcp_grant(expires_at);

CREATE TABLE IF NOT EXISTS sys_mcp_used_refresh (
    token_hash VARCHAR(64) PRIMARY KEY,
    grant_id UUID NOT NULL REFERENCES sys_mcp_grant(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mcp_used_grant ON sys_mcp_used_refresh(grant_id);

-- Manual registrations have no expiry. Anonymous registrations expire unless used.
CREATE TABLE IF NOT EXISTS sys_mcp_client (
    client_id VARCHAR(64) PRIMARY KEY,
    client_name VARCHAR(100) NOT NULL,
    redirect_uris TEXT[] NOT NULL,
    scopes TEXT[] NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    revision INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ,
    CHECK (cardinality(redirect_uris) BETWEEN 1 AND 8),
    CHECK (cardinality(scopes) > 0)
);
-- Existing and dynamically registered clients are public (no secret verifier).
ALTER TABLE sys_mcp_client ADD COLUMN IF NOT EXISTS client_secret_hash VARCHAR(43);
CREATE INDEX IF NOT EXISTS idx_mcp_client_expiry ON sys_mcp_client(expires_at);
CREATE INDEX IF NOT EXISTS idx_mcp_grant_client ON sys_mcp_grant(client_id,expires_at);

-- Preserve previously issued grants and their known callbacks on upgrade.
INSERT INTO sys_mcp_client(client_id,client_name,redirect_uris,scopes,expires_at)
SELECT client_id, max(client_name), array_agg(DISTINCT redirect_uri::text),
       ARRAY['channels:read','channels:write','subscriptions:write','documents:upload'],
       max(expires_at) + interval '60 days'
FROM sys_mcp_grant GROUP BY client_id
ON CONFLICT (client_id) DO NOTHING;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_mcp_grant_client'
                   AND conrelid='sys_mcp_grant'::regclass) THEN
        ALTER TABLE sys_mcp_grant ADD CONSTRAINT fk_mcp_grant_client FOREIGN KEY (client_id)
            REFERENCES sys_mcp_client(client_id) ON DELETE CASCADE;
    END IF;
END $$;
