-- Work-email verification for communities: a code mailed to an official address proves the manager works
-- for the organization. Only the domain and a keyed hash of the address are stored, never the address.
CREATE TABLE community_email_check (
    id            UUID PRIMARY KEY,
    circle_id     UUID        NOT NULL REFERENCES circle (id) ON DELETE CASCADE,
    user_id       UUID        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    email_domain  VARCHAR(255) NOT NULL,
    email_hash    VARCHAR(64) NOT NULL,
    org_name      VARCHAR(120) NOT NULL,
    sector        VARCHAR(16) NOT NULL,
    code_hash     VARCHAR(64) NOT NULL,
    attempts      INT         NOT NULL DEFAULT 0,
    expires_at    TIMESTAMPTZ NOT NULL,
    verified_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_email_check_circle ON community_email_check (circle_id, created_at DESC);
CREATE INDEX idx_email_check_user ON community_email_check (user_id, created_at);
