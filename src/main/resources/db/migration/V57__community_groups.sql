-- Groups inside a community (WhatsApp Communities): a group belongs to at most one community.
CREATE TABLE community_group (
    community_id UUID        NOT NULL REFERENCES circle (id),
    group_id     UUID        NOT NULL REFERENCES group_chat (id),
    added_by     UUID        NOT NULL,
    added_at     TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (community_id, group_id)
);
CREATE UNIQUE INDEX community_group_one_community ON community_group (group_id);
