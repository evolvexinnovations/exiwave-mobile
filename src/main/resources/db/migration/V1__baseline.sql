-- ExiWave baseline schema.
-- Principles: server holds identity, device, relationship, policy and *coordination* metadata.
-- Content-bearing rows (message_envelope, status_post, transfer_blob) are opaque ciphertext with an
-- explicit expires_at and are deleted by the retention job. No permanent chat history, media or backups.

-- ---------------------------------------------------------------- identity
CREATE TABLE app_user (
    id                    UUID PRIMARY KEY,
    phone_hash            VARCHAR(64)  NOT NULL UNIQUE,      -- HMAC-SHA256(pepper, E.164); raw number is not stored
    phone_region          VARCHAR(2),
    display_name          VARCHAR(80)  NOT NULL DEFAULT '',
    about                 VARCHAR(200) NOT NULL DEFAULT '',
    state                 VARCHAR(24)  NOT NULL DEFAULT 'ACTIVE',  -- ACTIVE | SUSPENDED | DELETION_REQUESTED | DELETED
    deletion_requested_at TIMESTAMPTZ,
    created_at            TIMESTAMPTZ  NOT NULL,
    updated_at            TIMESTAMPTZ  NOT NULL,
    version               BIGINT       NOT NULL DEFAULT 0
);
CREATE INDEX idx_app_user_state_deletion ON app_user (state, deletion_requested_at);

CREATE TABLE otp_challenge (
    id              UUID PRIMARY KEY,
    phone_hash      VARCHAR(64) NOT NULL,
    code_hash       VARCHAR(64) NOT NULL,
    purpose         VARCHAR(16) NOT NULL,                      -- SIGN_IN
    expires_at      TIMESTAMPTZ NOT NULL,
    attempts        INT         NOT NULL DEFAULT 0,
    consumed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_otp_phone_created ON otp_challenge (phone_hash, created_at DESC);
CREATE INDEX idx_otp_expires ON otp_challenge (expires_at);

CREATE TABLE device (
    id                    UUID PRIMARY KEY,
    user_id               UUID        NOT NULL REFERENCES app_user (id),
    name                  VARCHAR(80) NOT NULL DEFAULT '',
    platform              VARCHAR(16) NOT NULL,                -- ANDROID | IOS | WEB | OTHER
    app_version           VARCHAR(32),
    push_provider         VARCHAR(16),                         -- expo | none
    push_token            VARCHAR(255),
    push_token_invalid_at TIMESTAMPTZ,
    identity_key          VARCHAR(512),                        -- client public identity key (opaque, base64)
    signed_prekey         VARCHAR(1024),                       -- opaque
    one_time_prekeys      TEXT,                                -- opaque JSON array, bounded by application
    key_version           INT         NOT NULL DEFAULT 0,
    created_at            TIMESTAMPTZ NOT NULL,
    last_seen_at          TIMESTAMPTZ,
    revoked_at            TIMESTAMPTZ,
    version               BIGINT      NOT NULL DEFAULT 0
);
CREATE INDEX idx_device_user_active ON device (user_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_device_push_token ON device (push_token) WHERE push_token IS NOT NULL;

CREATE TABLE auth_session (
    id                  UUID PRIMARY KEY,
    user_id             UUID        NOT NULL REFERENCES app_user (id),
    device_id           UUID        NOT NULL REFERENCES device (id),
    family_id           UUID        NOT NULL,                  -- rotation family; reuse of an old token revokes the family
    refresh_token_hash  VARCHAR(64) NOT NULL UNIQUE,
    expires_at          TIMESTAMPTZ NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL,
    last_used_at        TIMESTAMPTZ,
    revoked_at          TIMESTAMPTZ,
    revoke_reason       VARCHAR(32),
    replaced_by         UUID
);
CREATE INDEX idx_session_user_active ON auth_session (user_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_session_device ON auth_session (device_id);
CREATE INDEX idx_session_expires ON auth_session (expires_at);

-- ---------------------------------------------------------------- contacts
CREATE TABLE contact (
    id              UUID PRIMARY KEY,
    owner_id        UUID        NOT NULL REFERENCES app_user (id),
    contact_user_id UUID        NOT NULL REFERENCES app_user (id),
    alias           VARCHAR(80),
    created_at      TIMESTAMPTZ NOT NULL,
    UNIQUE (owner_id, contact_user_id),
    CHECK (owner_id <> contact_user_id)
);
CREATE INDEX idx_contact_contact_user ON contact (contact_user_id);

CREATE TABLE user_block (
    id          UUID PRIMARY KEY,
    blocker_id  UUID        NOT NULL REFERENCES app_user (id),
    blocked_id  UUID        NOT NULL REFERENCES app_user (id),
    created_at  TIMESTAMPTZ NOT NULL,
    UNIQUE (blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id)
);
CREATE INDEX idx_user_block_blocked ON user_block (blocked_id);

-- ---------------------------------------------------------------- privacy policy
CREATE TABLE communication_policy (
    user_id                  UUID PRIMARY KEY REFERENCES app_user (id),
    call_base                VARCHAR(24) NOT NULL DEFAULT 'CONTACTS_ONLY',   -- EVERYONE | CONTACTS_ONLY | SELECTED_PEOPLE_ONLY | NOBODY
    message_base             VARCHAR(24) NOT NULL DEFAULT 'EVERYONE',
    unknown_contact_mode     VARCHAR(16) NOT NULL DEFAULT 'ALLOW',           -- ALLOW | REJECT (for message_base EVERYONE)
    call_schedule_enabled    BOOLEAN     NOT NULL DEFAULT FALSE,
    message_schedule_enabled BOOLEAN     NOT NULL DEFAULT FALSE,
    quiet_hours_enabled      BOOLEAN     NOT NULL DEFAULT FALSE,
    quiet_start              TIME,
    quiet_end                TIME,
    dnd_enabled              BOOLEAN     NOT NULL DEFAULT FALSE,
    dnd_until                TIMESTAMPTZ,
    timezone                 VARCHAR(64) NOT NULL DEFAULT 'UTC',
    read_receipts_enabled    BOOLEAN     NOT NULL DEFAULT TRUE,
    version                  BIGINT      NOT NULL DEFAULT 1,
    updated_at               TIMESTAMPTZ NOT NULL
);

CREATE TABLE policy_person_rule (
    id                  UUID PRIMARY KEY,
    user_id             UUID        NOT NULL REFERENCES app_user (id),
    subject_user_id     UUID        NOT NULL REFERENCES app_user (id),
    channel             VARCHAR(8)  NOT NULL,                  -- CALL | MESSAGE
    effect              VARCHAR(8)  NOT NULL,                  -- ALLOW | DENY
    bypass_schedule     BOOLEAN     NOT NULL DEFAULT FALSE,
    bypass_quiet_hours  BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL,
    UNIQUE (user_id, subject_user_id, channel)
);

CREATE TABLE policy_schedule_window (
    id          UUID PRIMARY KEY,
    user_id     UUID        NOT NULL REFERENCES app_user (id),
    channel     VARCHAR(8)  NOT NULL,                          -- CALL | MESSAGE
    day_of_week SMALLINT    NOT NULL,                          -- 1 = Monday ... 7 = Sunday (ISO), evaluated in policy timezone
    start_time  TIME        NOT NULL,
    end_time    TIME        NOT NULL,                          -- end <= start means the window crosses midnight
    CHECK (day_of_week BETWEEN 1 AND 7)
);
CREATE INDEX idx_schedule_user_channel ON policy_schedule_window (user_id, channel);

CREATE TABLE policy_override (
    id          UUID PRIMARY KEY,
    user_id     UUID        NOT NULL REFERENCES app_user (id),
    channel     VARCHAR(8)  NOT NULL,                          -- CALL | MESSAGE
    mode        VARCHAR(16) NOT NULL,                          -- OPEN (ignore schedule) | CLOSED (nobody except exceptions)
    until       TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_override_user ON policy_override (user_id, until);

-- ---------------------------------------------------------------- groups
CREATE TABLE group_chat (
    id          UUID PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    description VARCHAR(500) NOT NULL DEFAULT '',
    created_by  UUID         NOT NULL REFERENCES app_user (id),
    only_admins_post BOOLEAN NOT NULL DEFAULT FALSE,
    only_admins_invite BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ  NOT NULL,
    updated_at  TIMESTAMPTZ  NOT NULL,
    deleted_at  TIMESTAMPTZ,
    version     BIGINT       NOT NULL DEFAULT 0
);

CREATE TABLE group_member (
    id        UUID PRIMARY KEY,
    group_id  UUID        NOT NULL REFERENCES group_chat (id),
    user_id   UUID        NOT NULL REFERENCES app_user (id),
    role      VARCHAR(8)  NOT NULL,                            -- OWNER | ADMIN | MEMBER
    added_by  UUID,
    joined_at TIMESTAMPTZ NOT NULL,
    UNIQUE (group_id, user_id)
);
CREATE INDEX idx_group_member_user ON group_member (user_id);

CREATE TABLE group_invite (
    id          UUID PRIMARY KEY,
    group_id    UUID        NOT NULL REFERENCES group_chat (id),
    inviter_id  UUID        NOT NULL REFERENCES app_user (id),
    invitee_id  UUID        NOT NULL REFERENCES app_user (id),
    state       VARCHAR(12) NOT NULL,                          -- PENDING | ACCEPTED | DECLINED | EXPIRED | CANCELLED
    created_at  TIMESTAMPTZ NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX uq_group_invite_pending ON group_invite (group_id, invitee_id) WHERE state = 'PENDING';
CREATE INDEX idx_group_invite_invitee ON group_invite (invitee_id, state);

-- ---------------------------------------------------------------- messaging transport (bounded)
CREATE TABLE message_envelope (
    id                 UUID PRIMARY KEY,
    sender_id          UUID        NOT NULL REFERENCES app_user (id),
    sender_device_id   UUID        NOT NULL,
    client_message_id  VARCHAR(64) NOT NULL,                   -- idempotency key chosen by the sending device
    conversation_type  VARCHAR(8)  NOT NULL,                   -- DIRECT | GROUP
    recipient_user_id  UUID,                                   -- DIRECT
    group_id           UUID,                                   -- GROUP
    content_type       VARCHAR(32) NOT NULL,                   -- text | voice | image | video | document | key-exchange | receipt
    envelope_header    VARCHAR(2048),                          -- opaque client protocol header (key ids, etc.)
    ciphertext         BYTEA       NOT NULL,                   -- opaque; never decrypted server-side
    sequence           BIGINT      NOT NULL,                   -- per-sender monotonic
    created_at         TIMESTAMPTZ NOT NULL,
    expires_at         TIMESTAMPTZ NOT NULL,
    UNIQUE (sender_id, client_message_id)
);
CREATE INDEX idx_envelope_expires ON message_envelope (expires_at);

CREATE TABLE message_delivery (
    id                  UUID PRIMARY KEY,
    envelope_id         UUID        NOT NULL REFERENCES message_envelope (id) ON DELETE CASCADE,
    recipient_user_id   UUID        NOT NULL,
    recipient_device_id UUID        NOT NULL,
    state               VARCHAR(12) NOT NULL,                  -- QUEUED | DELIVERED | PERSISTED | READ | EXPIRED | DROPPED
    ciphertext          BYTEA,                                 -- per-device ciphertext when the sender encrypted per device
    queued_at           TIMESTAMPTZ NOT NULL,
    delivered_at        TIMESTAMPTZ,
    persisted_at        TIMESTAMPTZ,
    read_at             TIMESTAMPTZ,
    expires_at          TIMESTAMPTZ NOT NULL,
    UNIQUE (envelope_id, recipient_device_id)
);
CREATE INDEX idx_delivery_device_pending ON message_delivery (recipient_device_id, queued_at) WHERE state IN ('QUEUED', 'DELIVERED');
CREATE INDEX idx_delivery_expires ON message_delivery (expires_at);

CREATE SEQUENCE message_sequence START 1 INCREMENT 1 CACHE 100;

-- ---------------------------------------------------------------- calls
CREATE TABLE call_session (
    id               UUID PRIMARY KEY,
    caller_id        UUID        NOT NULL REFERENCES app_user (id),
    callee_id        UUID        NOT NULL REFERENCES app_user (id),
    caller_device_id UUID        NOT NULL,
    callee_device_id UUID,
    media            VARCHAR(8)  NOT NULL,                     -- AUDIO | VIDEO
    screen_share     BOOLEAN     NOT NULL DEFAULT FALSE,
    state            VARCHAR(12) NOT NULL,                     -- RINGING | ACCEPTED | CONNECTED | ENDED
    end_reason       VARCHAR(16),                              -- COMPLETED | DECLINED | CANCELLED | BUSY | TIMEOUT | FAILED | MAX_DURATION
    created_at       TIMESTAMPTZ NOT NULL,
    accepted_at      TIMESTAMPTZ,
    connected_at     TIMESTAMPTZ,
    ended_at         TIMESTAMPTZ,
    version          BIGINT      NOT NULL DEFAULT 0
);
CREATE INDEX idx_call_active_users ON call_session (caller_id, callee_id) WHERE state <> 'ENDED';
CREATE INDEX idx_call_state_created ON call_session (state, created_at);

-- ---------------------------------------------------------------- notifications
CREATE TABLE notification_preference (
    user_id   UUID PRIMARY KEY REFERENCES app_user (id),
    messages  BOOLEAN NOT NULL DEFAULT TRUE,
    calls     BOOLEAN NOT NULL DEFAULT TRUE,
    groups    BOOLEAN NOT NULL DEFAULT TRUE,
    status    BOOLEAN NOT NULL DEFAULT TRUE,
    circles   BOOLEAN NOT NULL DEFAULT TRUE,
    reminders BOOLEAN NOT NULL DEFAULT TRUE,
    security  BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE push_outbox (
    id              UUID PRIMARY KEY,
    user_id         UUID         NOT NULL,
    device_id       UUID         NOT NULL,
    type            VARCHAR(32)  NOT NULL,
    dedupe_key      VARCHAR(128) NOT NULL UNIQUE,
    data_json       VARCHAR(2048) NOT NULL,                    -- ids only; never message content
    high_priority   BOOLEAN      NOT NULL DEFAULT FALSE,
    state           VARCHAR(12)  NOT NULL,                     -- PENDING | SENT | FAILED | DROPPED
    attempts        INT          NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ  NOT NULL,
    last_error      VARCHAR(255),
    provider_ticket VARCHAR(128),
    created_at      TIMESTAMPTZ  NOT NULL,
    sent_at         TIMESTAMPTZ
);
CREATE INDEX idx_push_outbox_pending ON push_outbox (next_attempt_at) WHERE state = 'PENDING';
CREATE INDEX idx_push_outbox_created ON push_outbox (created_at);

-- ---------------------------------------------------------------- status (ephemeral)
CREATE TABLE status_post (
    id           UUID PRIMARY KEY,
    author_id    UUID        NOT NULL REFERENCES app_user (id),
    content_type VARCHAR(32) NOT NULL,
    ciphertext   BYTEA       NOT NULL,
    audience     VARCHAR(16) NOT NULL,                         -- CONTACTS | SELECTED | CONTACTS_EXCEPT
    created_at   TIMESTAMPTZ NOT NULL,
    expires_at   TIMESTAMPTZ NOT NULL,
    deleted_at   TIMESTAMPTZ
);
CREATE INDEX idx_status_author ON status_post (author_id, expires_at);
CREATE INDEX idx_status_expires ON status_post (expires_at);

CREATE TABLE status_audience (
    status_id UUID NOT NULL REFERENCES status_post (id) ON DELETE CASCADE,
    user_id   UUID NOT NULL,
    PRIMARY KEY (status_id, user_id)
);

CREATE TABLE status_view (
    status_id UUID        NOT NULL REFERENCES status_post (id) ON DELETE CASCADE,
    viewer_id UUID        NOT NULL,
    viewed_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (status_id, viewer_id)
);

-- ---------------------------------------------------------------- media transfer (temporary relay)
CREATE TABLE transfer_session (
    id                UUID PRIMARY KEY,
    sender_id         UUID         NOT NULL REFERENCES app_user (id),
    recipient_user_id UUID,
    group_id          UUID,
    file_name         VARCHAR(255) NOT NULL,                   -- sanitized
    content_type      VARCHAR(100) NOT NULL,
    declared_size     BIGINT       NOT NULL,
    received_size     BIGINT       NOT NULL DEFAULT 0,
    checksum_sha256   VARCHAR(64),
    state             VARCHAR(12)  NOT NULL,                   -- CREATED | READY | COMPLETED | EXPIRED | CANCELLED
    created_at        TIMESTAMPTZ  NOT NULL,
    expires_at        TIMESTAMPTZ  NOT NULL,
    completed_at      TIMESTAMPTZ,
    download_count    INT          NOT NULL DEFAULT 0
);
CREATE INDEX idx_transfer_expires ON transfer_session (expires_at);
CREATE INDEX idx_transfer_recipient ON transfer_session (recipient_user_id, state);

CREATE TABLE transfer_blob (
    session_id UUID PRIMARY KEY REFERENCES transfer_session (id) ON DELETE CASCADE,
    data       BYTEA NOT NULL
);

-- ---------------------------------------------------------------- circles
CREATE TABLE circle (
    id          UUID PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    kind        VARCHAR(16)  NOT NULL,                         -- FAMILY | FRIENDS | INTEREST | TRAVEL | EVENT | OTHER
    description VARCHAR(500) NOT NULL DEFAULT '',
    created_by  UUID         NOT NULL REFERENCES app_user (id),
    created_at  TIMESTAMPTZ  NOT NULL,
    updated_at  TIMESTAMPTZ  NOT NULL,
    deleted_at  TIMESTAMPTZ,
    version     BIGINT       NOT NULL DEFAULT 0
);

CREATE TABLE circle_member (
    id        UUID PRIMARY KEY,
    circle_id UUID        NOT NULL REFERENCES circle (id),
    user_id   UUID        NOT NULL REFERENCES app_user (id),
    role      VARCHAR(12) NOT NULL,                            -- OWNER | MODERATOR | MEMBER
    state     VARCHAR(12) NOT NULL DEFAULT 'ACTIVE',           -- INVITED | ACTIVE | REMOVED
    joined_at TIMESTAMPTZ NOT NULL,
    UNIQUE (circle_id, user_id)
);
CREATE INDEX idx_circle_member_user ON circle_member (user_id);

CREATE TABLE circle_item (
    id           UUID PRIMARY KEY,
    circle_id    UUID          NOT NULL REFERENCES circle (id),
    type         VARCHAR(12)   NOT NULL,                       -- UPDATE | TASK | EVENT
    title        VARCHAR(200)  NOT NULL,
    body         VARCHAR(2000) NOT NULL DEFAULT '',
    starts_at    TIMESTAMPTZ,
    ends_at      TIMESTAMPTZ,
    due_at       TIMESTAMPTZ,
    assigned_to  UUID,
    completed_at TIMESTAMPTZ,
    created_by   UUID          NOT NULL,
    created_at   TIMESTAMPTZ   NOT NULL,
    updated_at   TIMESTAMPTZ   NOT NULL,
    deleted_at   TIMESTAMPTZ,
    version      BIGINT        NOT NULL DEFAULT 0
);
CREATE INDEX idx_circle_item_circle ON circle_item (circle_id, created_at DESC) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------- lists and reminders
CREATE TABLE shopping_list (
    id         UUID PRIMARY KEY,
    owner_id   UUID         NOT NULL REFERENCES app_user (id),
    name       VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ  NOT NULL,
    updated_at TIMESTAMPTZ  NOT NULL,
    deleted_at TIMESTAMPTZ,
    version    BIGINT       NOT NULL DEFAULT 0
);
CREATE INDEX idx_shopping_list_owner ON shopping_list (owner_id) WHERE deleted_at IS NULL;

CREATE TABLE shopping_list_share (
    list_id    UUID        NOT NULL REFERENCES shopping_list (id) ON DELETE CASCADE,
    user_id    UUID        NOT NULL REFERENCES app_user (id),
    permission VARCHAR(8)  NOT NULL,                           -- VIEW | EDIT
    created_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (list_id, user_id)
);
CREATE INDEX idx_shopping_list_share_user ON shopping_list_share (user_id);

CREATE TABLE shopping_list_item (
    id             UUID PRIMARY KEY,
    list_id        UUID         NOT NULL REFERENCES shopping_list (id) ON DELETE CASCADE,
    client_item_id VARCHAR(64),
    text           VARCHAR(200) NOT NULL,
    quantity       VARCHAR(32),
    completed_at   TIMESTAMPTZ,
    created_by     UUID         NOT NULL,
    created_at     TIMESTAMPTZ  NOT NULL,
    updated_at     TIMESTAMPTZ  NOT NULL,
    deleted_at     TIMESTAMPTZ,
    UNIQUE (list_id, client_item_id)
);
CREATE INDEX idx_shopping_list_item_list ON shopping_list_item (list_id) WHERE deleted_at IS NULL;

CREATE TABLE reminder (
    id                 UUID PRIMARY KEY,
    owner_id           UUID         NOT NULL REFERENCES app_user (id),
    client_reminder_id VARCHAR(64),
    label              VARCHAR(200) NOT NULL,
    due_at             TIMESTAMPTZ  NOT NULL,
    timezone           VARCHAR(64)  NOT NULL,
    state              VARCHAR(12)  NOT NULL,                  -- SCHEDULED | FIRED | CANCELLED
    created_at         TIMESTAMPTZ  NOT NULL,
    updated_at         TIMESTAMPTZ  NOT NULL,
    fired_at           TIMESTAMPTZ,
    UNIQUE (owner_id, client_reminder_id)
);
CREATE INDEX idx_reminder_due ON reminder (due_at) WHERE state = 'SCHEDULED';
CREATE INDEX idx_reminder_owner ON reminder (owner_id, state);

-- ---------------------------------------------------------------- assistant
CREATE TABLE assistant_confirmation (
    id          UUID PRIMARY KEY,
    user_id     UUID          NOT NULL REFERENCES app_user (id),
    action_type VARCHAR(32)   NOT NULL,
    payload     VARCHAR(2048) NOT NULL,
    expires_at  TIMESTAMPTZ   NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ   NOT NULL
);
CREATE INDEX idx_assistant_confirmation_expires ON assistant_confirmation (expires_at);

-- ---------------------------------------------------------------- optional memory (opt-in)
CREATE TABLE memory_setting (
    user_id    UUID PRIMARY KEY REFERENCES app_user (id),
    enabled    BOOLEAN     NOT NULL DEFAULT FALSE,
    enabled_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE memory_entry (
    id         UUID PRIMARY KEY,
    user_id    UUID          NOT NULL REFERENCES app_user (id),
    content    VARCHAR(1000) NOT NULL,
    source     VARCHAR(32)   NOT NULL,                         -- USER | ASSISTANT
    source_ref VARCHAR(128),
    created_at TIMESTAMPTZ   NOT NULL,
    updated_at TIMESTAMPTZ   NOT NULL
);
CREATE INDEX idx_memory_entry_user ON memory_entry (user_id, created_at DESC);

-- ---------------------------------------------------------------- backup coordination (no content)
CREATE TABLE backup_manifest (
    id              UUID PRIMARY KEY,
    user_id         UUID        NOT NULL REFERENCES app_user (id),
    device_id       UUID        NOT NULL,
    format_version  INT         NOT NULL,
    size_bytes      BIGINT      NOT NULL,
    checksum_sha256 VARCHAR(64) NOT NULL,
    destination     VARCHAR(24) NOT NULL,                      -- DEVICE | GOOGLE_DRIVE | EMAIL | OTHER
    created_at      TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_backup_manifest_user ON backup_manifest (user_id, created_at DESC);

-- ---------------------------------------------------------------- abuse and audit
CREATE TABLE abuse_report (
    id               UUID PRIMARY KEY,
    reporter_id      UUID         NOT NULL REFERENCES app_user (id),
    reported_user_id UUID         REFERENCES app_user (id),
    group_id         UUID,
    status_id        UUID,
    category         VARCHAR(24)  NOT NULL,                    -- SPAM | HARASSMENT | ILLEGAL | OTHER
    note             VARCHAR(500) NOT NULL DEFAULT '',
    state            VARCHAR(12)  NOT NULL DEFAULT 'OPEN',     -- OPEN | REVIEWED | DISMISSED
    created_at       TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_abuse_report_reported ON abuse_report (reported_user_id, created_at DESC);

CREATE TABLE audit_event (
    id              UUID PRIMARY KEY,
    occurred_at     TIMESTAMPTZ  NOT NULL,
    actor_user_id   UUID,
    actor_device_id UUID,
    action          VARCHAR(64)  NOT NULL,
    target_type     VARCHAR(64),
    target_id       VARCHAR(64),
    outcome         VARCHAR(16)  NOT NULL,
    request_id      VARCHAR(64),
    metadata        VARCHAR(1024)
);
CREATE INDEX idx_audit_actor_time ON audit_event (actor_user_id, occurred_at DESC);
CREATE INDEX idx_audit_time ON audit_event (occurred_at);

-- ---------------------------------------------------------------- idempotency (generic POST replay protection)
CREATE TABLE idempotency_record (
    key_hash        VARCHAR(64) PRIMARY KEY,                   -- SHA-256(userId + ':' + key)
    user_id         UUID        NOT NULL,
    response_status INT         NOT NULL,
    response_body   TEXT        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL,
    expires_at      TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_idempotency_expires ON idempotency_record (expires_at);
