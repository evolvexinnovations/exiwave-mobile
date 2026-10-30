-- WhatsApp parity: group invite links, join requests (admin approval), and two personal privacy choices.

-- Who may add me to groups directly (others send a private invite I can accept): EVERYONE | CONTACTS | NOBODY.
ALTER TABLE app_user ADD COLUMN group_add_visibility varchar(20) NOT NULL DEFAULT 'EVERYONE';
-- Who may see my "About": EVERYONE | CONTACTS | NOBODY.
ALTER TABLE app_user ADD COLUMN about_visibility varchar(20) NOT NULL DEFAULT 'EVERYONE';

-- "Approve new members": people joining by link become requests an admin approves.
ALTER TABLE group_chat ADD COLUMN join_approval boolean NOT NULL DEFAULT false;

-- One live invite link per group; resetting replaces the token (old links stop working).
CREATE TABLE group_invite_link (
    group_id    UUID         PRIMARY KEY REFERENCES group_chat (id) ON DELETE CASCADE,
    token       varchar(40)  NOT NULL UNIQUE,
    created_by  UUID         NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL
);

CREATE TABLE group_join_request (
    id          UUID         PRIMARY KEY,
    group_id    UUID         NOT NULL REFERENCES group_chat (id) ON DELETE CASCADE,
    user_id     UUID         NOT NULL,
    state       varchar(12)  NOT NULL DEFAULT 'PENDING',
    created_at  TIMESTAMPTZ  NOT NULL,
    decided_by  UUID,
    decided_at  TIMESTAMPTZ
);
CREATE INDEX group_join_request_group_state ON group_join_request (group_id, state);
CREATE UNIQUE INDEX group_join_request_one_pending ON group_join_request (group_id, user_id) WHERE state = 'PENDING';

-- Two-step verification (WhatsApp): a 6-digit PIN asked when the number is registered on a new phone.
ALTER TABLE app_user ADD COLUMN two_step_pin_hash varchar(100);
ALTER TABLE app_user ADD COLUMN two_step_reset_at TIMESTAMPTZ;
CREATE TABLE two_step_challenge (
    id           UUID         PRIMARY KEY,
    user_id      UUID         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    device_name  varchar(80),
    platform     varchar(16)  NOT NULL,
    app_version  varchar(32),
    device_id    UUID,
    attempts     int          NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ  NOT NULL,
    expires_at   TIMESTAMPTZ  NOT NULL,
    consumed_at  TIMESTAMPTZ
);
CREATE INDEX two_step_challenge_user ON two_step_challenge (user_id);
