-- Group settings + personal presence privacy.
--
-- Group privacy defaults (every existing and new group): read receipts are NOT collected and NOT shown,
-- read timestamps hidden, delivery information shown, typing/recording indicators on. Existing
-- groups keep their current "who can send" and "who can add members" choices; NEW groups default to
-- "admins only" for adding/inviting (set by the application on create).
--
-- NOTE: numbered V20 so it does not collide with V19__exiwave_connect.sql (pending patch). If V20 is
-- deployed before V19, Flyway will refuse V19 later unless out-of-order is enabled — deploy V19 first
-- or together.
ALTER TABLE group_chat ADD COLUMN show_read_receipts   BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE group_chat ADD COLUMN track_read_receipts  BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE group_chat ADD COLUMN show_read_timestamps BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE group_chat ADD COLUMN show_delivery_info   BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE group_chat ADD COLUMN show_typing          BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE group_chat ADD COLUMN show_recording       BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE group_chat ADD COLUMN settings_updated_by  UUID;
ALTER TABLE group_chat ADD COLUMN settings_updated_at  TIMESTAMP WITH TIME ZONE;

-- Personal presence privacy, separate from group settings and from the communication policy.
CREATE TABLE presence_privacy (
    user_id              UUID PRIMARY KEY,
    typing_enabled       BOOLEAN     NOT NULL DEFAULT TRUE,
    last_seen_visibility VARCHAR(16) NOT NULL DEFAULT 'CONTACTS',   -- EVERYONE | CONTACTS | CONTACTS_EXCEPT | NOBODY
    online_visibility    VARCHAR(20) NOT NULL DEFAULT 'SAME_AS_LAST_SEEN', -- EVERYONE | SAME_AS_LAST_SEEN
    updated_at           TIMESTAMP WITH TIME ZONE NOT NULL
);

-- "My contacts except…": people who must never see this user's last seen / online.
CREATE TABLE presence_privacy_exception (
    user_id     UUID NOT NULL,
    excluded_id UUID NOT NULL,
    created_at  TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (user_id, excluded_id)
);
CREATE INDEX idx_presence_exc_excluded ON presence_privacy_exception (excluded_id);
