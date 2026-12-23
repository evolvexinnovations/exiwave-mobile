-- 23 Dec (tester rows 22–43 + owner mockup): channel banner, and channel Status (photo / video / text that admins
-- post; followers view it; it disappears after its validity period).
ALTER TABLE channel ADD COLUMN banner_updated_at TIMESTAMPTZ;
CREATE TABLE channel_banner (
    channel_id   UUID PRIMARY KEY REFERENCES channel (id),
    content_type VARCHAR(100) NOT NULL,
    data         BYTEA        NOT NULL,
    updated_at   TIMESTAMPTZ  NOT NULL
);

CREATE TABLE channel_status (
    id                UUID PRIMARY KEY,
    channel_id        UUID         NOT NULL REFERENCES channel (id),
    author_id         UUID         NOT NULL REFERENCES app_user (id),
    kind              VARCHAR(8)   NOT NULL,             -- image | video | text
    text              VARCHAR(700),
    bg                VARCHAR(16),
    media_transfer_id UUID,
    mime_type         VARCHAR(100),
    width             INT,
    height            INT,
    duration_ms       INT,
    created_at        TIMESTAMPTZ  NOT NULL,
    expires_at        TIMESTAMPTZ  NOT NULL,
    deleted_at        TIMESTAMPTZ,
    media_released    BOOLEAN      NOT NULL DEFAULT FALSE
);
CREATE INDEX idx_channel_status_live ON channel_status (channel_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_channel_status_expiry ON channel_status (expires_at) WHERE media_released = FALSE;

CREATE TABLE channel_status_view (
    status_id UUID        NOT NULL REFERENCES channel_status (id),
    user_id   UUID        NOT NULL REFERENCES app_user (id),
    viewed_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (status_id, user_id)
);
