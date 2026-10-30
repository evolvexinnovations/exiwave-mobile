-- Chat settings synced across a user's devices (phone + linked web), like WhatsApp's chat-level settings:
-- pin, archive, mute, favourite, mark-as-unread, clear / delete chat, starred messages.
-- Only conversation keys, flags and message ids are stored — never message content. Additive only.
-- Numbered V40 to stay clear of migrations still pending in other branches (V26-V39).

CREATE TABLE chat_setting (
    user_id          UUID         NOT NULL REFERENCES app_user (id),
    conversation_key VARCHAR(80)  NOT NULL,          -- direct:<userId> | group:<groupId>
    pinned_at        TIMESTAMPTZ,                    -- null = not pinned; newest pin first
    archived         BOOLEAN      NOT NULL DEFAULT FALSE,
    favourite        BOOLEAN      NOT NULL DEFAULT FALSE,
    marked_unread    BOOLEAN      NOT NULL DEFAULT FALSE,
    muted_until      BIGINT,                         -- epoch ms; -1 = always; null = not muted
    cleared_at       TIMESTAMPTZ,                    -- messages sent before this are hidden on every device
    deleted_at       TIMESTAMPTZ,                    -- chat deleted: hidden until a newer message arrives
    version          BIGINT       NOT NULL,
    updated_at       TIMESTAMPTZ  NOT NULL,
    PRIMARY KEY (user_id, conversation_key)
);

CREATE TABLE chat_starred (
    user_id          UUID         NOT NULL REFERENCES app_user (id),
    conversation_key VARCHAR(80)  NOT NULL,
    message_id       VARCHAR(80)  NOT NULL,          -- the message's clientMessageId (an opaque random id)
    starred_at       TIMESTAMPTZ  NOT NULL,
    PRIMARY KEY (user_id, conversation_key, message_id)
);
CREATE INDEX idx_chat_starred_user ON chat_starred (user_id, starred_at DESC);
