-- "Ask about this" and customer photos: a customer can reach the business team directly from a product, without any
-- workflow. Such a chat is a conversation in HANDOFF with no workflow behind it.
ALTER TABLE connect_conversation ALTER COLUMN workflow_id DROP NOT NULL;
ALTER TABLE connect_conversation ALTER COLUMN version_id DROP NOT NULL;
ALTER TABLE connect_conversation ALTER COLUMN execution_id DROP NOT NULL;

-- Photos a customer sent while the team handles the chat, so the team can see them in Conversations.
-- AES-GCM encrypted with the Connect secret key; deleted with the chat's messages (30 days after it closes).
CREATE TABLE connect_chat_photo (
    id              UUID PRIMARY KEY,
    org_id          UUID        NOT NULL REFERENCES organization (id),
    conversation_id UUID        NOT NULL REFERENCES connect_conversation (id) ON DELETE CASCADE,
    content_type    VARCHAR(40) NOT NULL,
    size_bytes      INT         NOT NULL,
    data_enc        BYTEA       NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_chat_photo_conversation ON connect_chat_photo (conversation_id);
