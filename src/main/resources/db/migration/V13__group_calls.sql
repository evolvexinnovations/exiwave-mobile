-- Group voice/video calls (LiveKit rooms): one active call per group; members join/leave freely.
CREATE TABLE group_call (
    id              UUID PRIMARY KEY,
    group_id        UUID        NOT NULL REFERENCES group_chat (id),
    started_by      UUID        NOT NULL REFERENCES app_user (id),
    media           VARCHAR(8)  NOT NULL,                 -- AUDIO | VIDEO
    state           VARCHAR(8)  NOT NULL,                 -- ACTIVE | ENDED
    created_at      TIMESTAMPTZ NOT NULL,
    ended_at        TIMESTAMPTZ,
    peak_participants INT       NOT NULL DEFAULT 0
);
CREATE INDEX idx_group_call_active ON group_call (group_id) WHERE state = 'ACTIVE';

CREATE TABLE group_call_participant (
    call_id     UUID        NOT NULL REFERENCES group_call (id) ON DELETE CASCADE,
    user_id     UUID        NOT NULL REFERENCES app_user (id),
    joined_at   TIMESTAMPTZ NOT NULL,
    left_at     TIMESTAMPTZ,
    PRIMARY KEY (call_id, user_id)
);
