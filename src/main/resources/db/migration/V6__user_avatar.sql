-- Profile photos. A cache-busting timestamp on app_user (cheap to read in profile queries) plus a
-- separate table holding the bytes (loaded only when the image itself is served).
ALTER TABLE app_user ADD COLUMN avatar_updated_at timestamptz;

CREATE TABLE user_avatar (
    user_id      uuid PRIMARY KEY,
    content_type varchar(100) NOT NULL,
    data         bytea NOT NULL,
    updated_at   timestamptz NOT NULL
);
