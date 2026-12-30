-- 30 Dec (web tester rows 52, 56).
-- 56: a person invited to a channel sees Accept / Decline (not "Request to join"); accepting follows it, whatever its
--     follow policy; declining drops the invitation.
CREATE TABLE channel_member_invite (
    channel_id  UUID NOT NULL REFERENCES channel(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL,
    inviter_id  UUID NOT NULL,
    invited_at  TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX ix_channel_member_invite_user ON channel_member_invite (user_id);
-- 52: a channel update can be a Poll, a Quiz (one right answer) or a Question (followers write an answer the admins read).
ALTER TABLE channel_post ADD COLUMN poll_json TEXT;
CREATE TABLE channel_poll_vote (
    post_id   UUID NOT NULL REFERENCES channel_post(id) ON DELETE CASCADE,
    user_id   UUID NOT NULL,
    choice    SMALLINT NOT NULL,          -- the option's index; 0 for a Question's answer
    answer    VARCHAR(500),               -- a Question's written answer
    voted_at  TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (post_id, user_id, choice)
);
CREATE INDEX ix_channel_poll_vote_user ON channel_poll_vote (user_id);
