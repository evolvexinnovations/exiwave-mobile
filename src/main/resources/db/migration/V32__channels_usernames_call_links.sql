-- WhatsApp parity, round 5: Channels, usernames, call links / scheduled calls, change number, larger groups.

-- Usernames: chat with someone without sharing phone numbers. Lower-case, unique.
ALTER TABLE app_user ADD COLUMN username varchar(32);
CREATE UNIQUE INDEX app_user_username_unique ON app_user (username) WHERE username IS NOT NULL;

-- Channels: one-to-many broadcasts people follow. Like WhatsApp Channels these are NOT end-to-end
-- encrypted (they're public by design); followers' identities are never shown to admins.
CREATE TABLE channel (
    id            UUID         PRIMARY KEY,
    name          varchar(100) NOT NULL,
    description   varchar(500) NOT NULL DEFAULT '',
    owner_id      UUID         NOT NULL,
    verified      boolean      NOT NULL DEFAULT false,
    avatar_updated_at TIMESTAMPTZ,
    created_at    TIMESTAMPTZ  NOT NULL,
    updated_at    TIMESTAMPTZ  NOT NULL,
    deleted_at    TIMESTAMPTZ
);
CREATE INDEX channel_name_lower ON channel (lower(name));

CREATE TABLE channel_admin (
    channel_id UUID        NOT NULL REFERENCES channel (id) ON DELETE CASCADE,
    user_id    UUID        NOT NULL,
    role       varchar(8)  NOT NULL,
    added_at   TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE channel_follow (
    channel_id  UUID        NOT NULL REFERENCES channel (id) ON DELETE CASCADE,
    user_id     UUID        NOT NULL,
    muted       boolean     NOT NULL DEFAULT false,
    followed_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX channel_follow_user ON channel_follow (user_id);

CREATE TABLE channel_post (
    id          UUID          PRIMARY KEY,
    channel_id  UUID          NOT NULL REFERENCES channel (id) ON DELETE CASCADE,
    author_id   UUID          NOT NULL,
    text        varchar(4000) NOT NULL DEFAULT '',
    link_url    varchar(1000),
    image_type  varchar(100),
    image_data  bytea,
    created_at  TIMESTAMPTZ   NOT NULL,
    edited_at   TIMESTAMPTZ,
    deleted_at  TIMESTAMPTZ
);
CREATE INDEX channel_post_channel_time ON channel_post (channel_id, created_at DESC);

CREATE TABLE channel_reaction (
    post_id    UUID        NOT NULL REFERENCES channel_post (id) ON DELETE CASCADE,
    user_id    UUID        NOT NULL,
    emoji      varchar(16) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (post_id, user_id)
);

ALTER TABLE abuse_report ADD COLUMN channel_id UUID;

-- Call links (WhatsApp): anyone with the link joins the same call; optional title and start time
-- (scheduled calls).
CREATE TABLE call_link (
    id           UUID         PRIMARY KEY,
    token        varchar(40)  NOT NULL UNIQUE,
    creator_id   UUID         NOT NULL,
    media        varchar(8)   NOT NULL,
    title        varchar(120) NOT NULL DEFAULT '',
    scheduled_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ  NOT NULL,
    revoked_at   TIMESTAMPTZ
);
CREATE INDEX call_link_creator ON call_link (creator_id);

CREATE TABLE call_link_presence (
    link_id   UUID        NOT NULL REFERENCES call_link (id) ON DELETE CASCADE,
    user_id   UUID        NOT NULL,
    joined_at TIMESTAMPTZ NOT NULL,
    left_at   TIMESTAMPTZ,
    PRIMARY KEY (link_id, user_id)
);
