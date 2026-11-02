-- Round 8: drop-in group voice chats (audio-only LiveKit room "vchat-<groupId>", not a ringing call).
CREATE TABLE group_voice_chat (
    id           UUID PRIMARY KEY,
    group_id     UUID        NOT NULL REFERENCES group_chat (id),
    started_by   UUID        NOT NULL REFERENCES app_user (id),
    started_at   TIMESTAMPTZ NOT NULL,
    empty_since  TIMESTAMPTZ,                         -- set while nobody is in it; ends 60 min later
    ended_at     TIMESTAMPTZ,
    end_reason   VARCHAR(24)
);
-- At most one running voice chat per group (also the conflict target for a race-free start).
CREATE UNIQUE INDEX uq_group_voice_chat_active ON group_voice_chat (group_id) WHERE ended_at IS NULL;

CREATE TABLE group_voice_chat_participant (
    chat_id    UUID        NOT NULL REFERENCES group_voice_chat (id) ON DELETE CASCADE,
    user_id    UUID        NOT NULL REFERENCES app_user (id),
    joined_at  TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX idx_group_voice_chat_participant_user ON group_voice_chat_participant (user_id);
