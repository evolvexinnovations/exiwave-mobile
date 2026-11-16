-- Status likes: a viewer can like a contact's status (one like per person per status). The author sees who liked
-- it next to who viewed it; rows go with the status (cascade) and with the liker's account (eraseUserData).
CREATE TABLE status_like (
    status_id UUID        NOT NULL REFERENCES status_post (id) ON DELETE CASCADE,
    user_id   UUID        NOT NULL,
    liked_at  TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (status_id, user_id)
);
CREATE INDEX idx_status_like_status ON status_like (status_id);
