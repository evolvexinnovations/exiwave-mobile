-- 23 Dec (owner mockups): Groups, Circles and Channels settings.

-- Circle notifications in detail, and channel updates. The existing groups / circles switches stay the masters.
ALTER TABLE notification_preference ADD COLUMN circle_messages      BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE notification_preference ADD COLUMN circle_mentions      BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE notification_preference ADD COLUMN circle_announcements BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE notification_preference ADD COLUMN circle_invites       BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE notification_preference ADD COLUMN channels             BOOLEAN NOT NULL DEFAULT TRUE;

-- Channels: a category (for Find Channels and content preferences), who can find and who can follow, an invite
-- code for invite-only channels, and a photo.
ALTER TABLE channel ADD COLUMN category       VARCHAR(16) NOT NULL DEFAULT 'OTHER';
ALTER TABLE channel ADD COLUMN discoverable   VARCHAR(10) NOT NULL DEFAULT 'EVERYONE';   -- EVERYONE | CONTACTS | NOBODY
ALTER TABLE channel ADD COLUMN follow_policy  VARCHAR(10) NOT NULL DEFAULT 'EVERYONE';   -- EVERYONE | CONTACTS | INVITE
ALTER TABLE channel ADD COLUMN invite_code    VARCHAR(24);
CREATE TABLE channel_avatar (
    channel_id   UUID PRIMARY KEY REFERENCES channel (id),
    content_type VARCHAR(100) NOT NULL,
    data         BYTEA        NOT NULL,
    updated_at   TIMESTAMPTZ  NOT NULL
);

-- Channels someone blocked: never shown to them again (Find, search, links) until unblocked.
CREATE TABLE channel_block (
    user_id    UUID        NOT NULL REFERENCES app_user (id),
    channel_id UUID        NOT NULL REFERENCES channel (id),
    created_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, channel_id)
);

-- Channels settings → Notifications → Notification Preview (off = "New update from a channel you follow.").
ALTER TABLE notification_preference ADD COLUMN channel_preview BOOLEAN NOT NULL DEFAULT TRUE;

-- Groups settings → Who can add me to groups → "My contacts except…": the contacts who may NOT add me.
CREATE TABLE group_add_exclusion (
    user_id     UUID        NOT NULL REFERENCES app_user (id),
    excluded_id UUID        NOT NULL REFERENCES app_user (id),
    created_at  TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, excluded_id)
);

-- Notification Sound / Vibration for Groups, Circles and Channels: the Android notification channel the phone made
-- for the chosen tone + vibration ("exi-c-<tone>-<vibration>-v1"), so closed-app pushes use it. Null = the normal one.
ALTER TABLE notification_preference ADD COLUMN group_channel   VARCHAR(40);
ALTER TABLE notification_preference ADD COLUMN circle_channel  VARCHAR(40);
ALTER TABLE notification_preference ADD COLUMN channel_channel VARCHAR(40);
