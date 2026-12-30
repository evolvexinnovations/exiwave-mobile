-- 30 Dec (web tester rows 33 and 36):
--  * people can ask to follow an invite-only channel; its owner and admins approve (which adds them) or decline.
--  * a channel update can carry a file or a voice message (stored like the post photo).
CREATE TABLE channel_join_request (
    channel_id   UUID        NOT NULL REFERENCES channel (id) ON DELETE CASCADE,
    user_id      UUID        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    requested_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX channel_join_request_channel_time ON channel_join_request (channel_id, requested_at);

ALTER TABLE channel_post
    ADD COLUMN file_name   VARCHAR(200),
    ADD COLUMN file_type   VARCHAR(100),
    ADD COLUMN file_size   INTEGER,
    ADD COLUMN duration_ms INTEGER,
    ADD COLUMN file_data   BYTEA;
