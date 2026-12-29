-- Pending schema changes for the next release. Flyway reruns this entire file
-- when its checksum changes. Keep every statement safe to repeat.
-- At release, promote the changes to V<major>.<minor>.0__<name>.sql and
-- retain this file (comments only) for the next development cycle.

-- Public file links
ALTER TABLE sys_storage_setting
    ADD COLUMN IF NOT EXISTS public_file_expiry_seconds INTEGER NOT NULL DEFAULT 86400;

-- Password reset and channel issues
ALTER TABLE sys_site_setting
    ADD COLUMN IF NOT EXISTS password_reset_enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE kb_channel
    ADD COLUMN IF NOT EXISTS issue_enabled BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE sys_site_setting
SET password_reset_enabled = TRUE
WHERE password_reset_enabled IS NULL;

UPDATE kb_channel
SET issue_enabled = TRUE
WHERE issue_enabled IS NULL;

-- Visual embeddings
ALTER TABLE sys_rag_setting
    ADD COLUMN IF NOT EXISTS visual_embedding_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS visual_embedding_model_id BIGINT,
    ADD COLUMN IF NOT EXISTS visual_context_enabled BOOLEAN NOT NULL DEFAULT FALSE;

-- Track completed scans even when no embedded images were found.
ALTER TABLE kb_document ADD COLUMN IF NOT EXISTS visual_index_key TEXT;

-- Images are read from the original document on demand. No duplicate binary or signed URL.
CREATE TABLE IF NOT EXISTS document_visual (
    id BIGSERIAL PRIMARY KEY,
    document_id BIGINT NOT NULL REFERENCES kb_document(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    page_number INTEGER NOT NULL,
    image_index INTEGER NOT NULL,
    image_hash VARCHAR(64) NOT NULL,
    model_id BIGINT NOT NULL,
    dimension INTEGER NOT NULL,
    embedding vector NOT NULL,
    CHECK (vector_dims(embedding) = dimension),
    UNIQUE (document_id, version, page_number, image_index)
);
CREATE INDEX IF NOT EXISTS idx_visual_model ON document_visual(model_id, dimension);
-- Typed partial indexes keep different vector lengths separate. Other dimensions use exact search.
CREATE INDEX IF NOT EXISTS idx_visual_512 ON document_visual
    USING hnsw ((embedding::vector(512)) vector_cosine_ops) WHERE dimension = 512;
CREATE INDEX IF NOT EXISTS idx_visual_768 ON document_visual
    USING hnsw ((embedding::vector(768)) vector_cosine_ops) WHERE dimension = 768;
CREATE INDEX IF NOT EXISTS idx_visual_1024 ON document_visual
    USING hnsw ((embedding::vector(1024)) vector_cosine_ops) WHERE dimension = 1024;

-- Dashboard diagnostics
-- Older events have no reliable trace association or upstream response code.
ALTER TABLE sys_metric_event
    ADD COLUMN IF NOT EXISTS trace_id VARCHAR(40),
    ADD COLUMN IF NOT EXISTS error_code VARCHAR(32);

-- Desktop policy and research prompts. Existing settings retain their defaults.
ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS disabled_tools TEXT NOT NULL DEFAULT '';
ALTER TABLE sys_prompt_setting ADD COLUMN IF NOT EXISTS agent_plan_prompt TEXT;
ALTER TABLE sys_prompt_setting ADD COLUMN IF NOT EXISTS additional_prompts TEXT NOT NULL DEFAULT '{}';
ALTER TABLE sys_prompt_setting ADD COLUMN IF NOT EXISTS agent_answer_prompt TEXT;

-- Only opaque project identifiers are stored on the server. Paths stay on the device.
ALTER TABLE chat_conversation ADD COLUMN IF NOT EXISTS workspace_id VARCHAR(36) NOT NULL DEFAULT 'default';
-- Ordinary chats now belong to the default workspace, including archived threads.
ALTER TABLE chat_conversation ALTER COLUMN workspace_id SET DEFAULT 'default';
UPDATE chat_conversation SET workspace_id = 'default' WHERE workspace_id = 'ordinary';
CREATE INDEX IF NOT EXISTS idx_chat_workspace_recent
    ON chat_conversation (user_id, archived, workspace_id, pinned DESC, pinned_time DESC, update_time DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_chat_recent
    ON chat_conversation (user_id, archived, pinned DESC, pinned_time DESC, update_time DESC, id DESC);

-- Skills belong directly to the same USER/TEAM spaces as channels.
CREATE TABLE IF NOT EXISTS kb_skill (
    id BIGSERIAL PRIMARY KEY,
    owner_type VARCHAR(4) NOT NULL CHECK (owner_type IN ('USER', 'TEAM')),
    owner_id BIGINT NOT NULL,
    name VARCHAR(80) NOT NULL,
    description VARCHAR(300) NOT NULL DEFAULT '',
    instructions TEXT NOT NULL,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_skill_space_name
    ON kb_skill(owner_type, owner_id, lower(name)) WHERE NOT is_deleted;
CREATE TABLE IF NOT EXISTS kb_skill_subscription (
    skill_id BIGINT NOT NULL REFERENCES kb_skill(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
    PRIMARY KEY (skill_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_skill_subscription_user ON kb_skill_subscription(user_id);

-- Moderation is independent of the owner's sharing preference.
ALTER TABLE kb_skill ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- Retain the template identity on user edits and soft deletion.
ALTER TABLE kb_skill ADD COLUMN IF NOT EXISTS builtin_key VARCHAR(32);
CREATE UNIQUE INDEX IF NOT EXISTS uk_skill_builtin
    ON kb_skill(owner_type, owner_id, builtin_key) WHERE builtin_key IS NOT NULL;

-- Zero leaves the corresponding per-task Agent budget unset.
ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS agent_max_steps INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS agent_max_tools INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS agent_max_per_tool INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS agent_result_chars INTEGER NOT NULL DEFAULT 16000;
ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS agent_show_counts BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS agent_permission_ceiling VARCHAR(12) NOT NULL DEFAULT 'full';
ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS agent_token_budget INTEGER NOT NULL DEFAULT 256000;
ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS agent_max_output_tokens INTEGER NOT NULL DEFAULT 4096;
ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS agent_max_retries INTEGER NOT NULL DEFAULT 2;
