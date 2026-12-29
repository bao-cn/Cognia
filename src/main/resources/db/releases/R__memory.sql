-- Account opt-in. An absent row always means off.
CREATE TABLE IF NOT EXISTS chat_memory_setting (
    user_id bigint PRIMARY KEY REFERENCES sys_user(id) ON DELETE CASCADE,
    enabled boolean NOT NULL DEFAULT false,
    revision bigint NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS chat_memory (
    id bigserial PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
    manual boolean NOT NULL,
    scope varchar(16) NOT NULL CHECK (scope IN ('preference','workspace','task','checkpoint')),
    workspace_id varchar(36),
    conversation_id bigint REFERENCES chat_conversation(id) ON DELETE CASCADE,
    message_id bigint REFERENCES chat_message(id) ON DELETE CASCADE,
    content varchar(600) NOT NULL,
    version integer NOT NULL DEFAULT 1,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((scope = 'workspace') = (workspace_id IS NOT NULL)),
    CHECK ((scope IN ('task','checkpoint')) = (conversation_id IS NOT NULL)),
    CHECK (NOT manual OR scope IN ('preference','workspace'))
);
CREATE INDEX IF NOT EXISTS idx_chat_memory_user ON chat_memory(user_id, manual, scope, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_memory_message ON chat_memory(message_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_memory_checkpoint ON chat_memory(conversation_id) WHERE scope = 'checkpoint';
