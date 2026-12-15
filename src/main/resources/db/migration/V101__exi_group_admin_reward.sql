-- 13 Dec (owner): admins of a group that reaches 50 members get the Exi Assistant free for a while (20 messages and
-- 10 pictures a day). Length, size and daily limit are set in Admin Console → ExiWave App → Exi access.
ALTER TABLE exi_access_settings
    ADD COLUMN group_reward_enabled     BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN group_reward_min_members INT     NOT NULL DEFAULT 50 CHECK (group_reward_min_members BETWEEN 2 AND 100000),
    ADD COLUMN group_reward_days        INT     NOT NULL DEFAULT 30 CHECK (group_reward_days BETWEEN 1 AND 365),
    ADD COLUMN group_reward_daily_limit INT     NOT NULL DEFAULT 20 CHECK (group_reward_daily_limit BETWEEN 1 AND 10000);

-- One reward per person, ever (the first group that qualified). It runs to ends_at even if the group shrinks or the
-- person stops being an admin; after that the row stays, so the same person doesn't start a new free period.
CREATE TABLE exi_group_reward (
    user_id    UUID        PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    group_id   UUID        NOT NULL,
    starts_at  TIMESTAMPTZ NOT NULL,
    ends_at    TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
    notified   BOOLEAN     NOT NULL DEFAULT FALSE
);
CREATE INDEX idx_exi_group_reward_unnotified ON exi_group_reward (starts_at) WHERE NOT notified;
