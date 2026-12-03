-- TC-247 (30 Nov 2026): community redesign. Additive only; existing communities keep working.

-- Profile image, cover banner and optional details. Images live in community_image (bytes loaded only
-- when an image is served); the *_updated_at columns are cache-busting stamps read with the community.
ALTER TABLE circle ADD COLUMN avatar_updated_at TIMESTAMPTZ;
ALTER TABLE circle ADD COLUMN cover_updated_at  TIMESTAMPTZ;
ALTER TABLE circle ADD COLUMN category          VARCHAR(32);
ALTER TABLE circle ADD COLUMN website           VARCHAR(200);
ALTER TABLE circle ADD COLUMN info              VARCHAR(1000);
ALTER TABLE circle ADD COLUMN rules             VARCHAR(2000);

CREATE TABLE community_image (
    community_id UUID         NOT NULL REFERENCES circle (id) ON DELETE CASCADE,
    kind         VARCHAR(8)   NOT NULL CHECK (kind IN ('AVATAR', 'COVER')),
    content_type VARCHAR(100) NOT NULL,
    data         BYTEA        NOT NULL,
    updated_at   TIMESTAMPTZ  NOT NULL,
    PRIMARY KEY (community_id, kind)
);

-- Roles: OWNER | ADMIN | MODERATOR | MEMBER. Until now MODERATOR was the only management role and could
-- do everything an admin does (groups, details, members). Keep those people's powers: they become ADMIN.
-- MODERATOR is from now on the new, limited role.
UPDATE circle_member SET role = 'ADMIN' WHERE role = 'MODERATOR';

-- Announcements reuse circle_item (type ANNOUNCEMENT); admins can pin them.
ALTER TABLE circle_item ADD COLUMN pinned_at TIMESTAMPTZ;
CREATE INDEX idx_circle_item_announcements ON circle_item (circle_id, pinned_at DESC NULLS LAST, created_at DESC)
    WHERE deleted_at IS NULL AND type = 'ANNOUNCEMENT';

-- TC-253: status resharing.
-- allow_share: the author's "Allow sharing" for this status, enforced here (older rows: off).
-- reshare_of: a reshare points at the ORIGINAL status; it stores no content or media of its own and is
-- served with the original's (encrypted) content, only to people allowed to see the original too.
ALTER TABLE status_post ADD COLUMN allow_share BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE status_post ADD COLUMN reshare_of UUID REFERENCES status_post (id) ON DELETE CASCADE;
ALTER TABLE status_post ADD COLUMN original_author_id UUID;
CREATE INDEX idx_status_post_reshare_of ON status_post (reshare_of) WHERE reshare_of IS NOT NULL;
CREATE UNIQUE INDEX uq_status_post_one_reshare ON status_post (author_id, reshare_of) WHERE reshare_of IS NOT NULL AND deleted_at IS NULL;
