-- Group photos. A cache-busting timestamp on group_chat (cheap to read in group queries) plus a
-- separate table holding the bytes (loaded only when the image itself is served). Mirrors user_avatar.
ALTER TABLE group_chat ADD COLUMN avatar_updated_at timestamptz;

CREATE TABLE group_avatar (
    group_id     uuid PRIMARY KEY,
    content_type varchar(100) NOT NULL,
    data         bytea NOT NULL,
    updated_at   timestamptz NOT NULL
);
