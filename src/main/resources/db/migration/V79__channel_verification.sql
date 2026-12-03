-- 3 Dec (owner): channels need verification, and admins see who follows.
-- A verified channel records whose badge it carries; requests are reviewed by platform verification reviewers.
ALTER TABLE channel ADD COLUMN verified_org_name VARCHAR(120);
ALTER TABLE channel ADD COLUMN verified_at TIMESTAMPTZ;
ALTER TABLE channel ADD COLUMN verified_by UUID;

CREATE TABLE channel_verification_request (
    id             UUID PRIMARY KEY,
    channel_id     UUID NOT NULL REFERENCES channel(id) ON DELETE CASCADE,
    requested_by   UUID NOT NULL,
    org_name       VARCHAR(120) NOT NULL,
    category       VARCHAR(24) NOT NULL CHECK (category IN ('GOVERNMENT', 'BUSINESS', 'EDUCATION', 'MEDIA', 'PUBLIC_FIGURE', 'ORGANIZATION', 'OTHER')),
    website        VARCHAR(200),
    official_email VARCHAR(200),
    note           VARCHAR(1000),
    status         VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
    reviewer_id    UUID,
    review_note    VARCHAR(500),
    created_at     TIMESTAMPTZ NOT NULL,
    decided_at     TIMESTAMPTZ
);
-- One open request per channel.
CREATE UNIQUE INDEX channel_verification_one_pending ON channel_verification_request (channel_id) WHERE status = 'PENDING';
CREATE INDEX channel_verification_queue ON channel_verification_request (status, created_at);
CREATE INDEX channel_follow_by_channel ON channel_follow (channel_id, followed_at DESC);
