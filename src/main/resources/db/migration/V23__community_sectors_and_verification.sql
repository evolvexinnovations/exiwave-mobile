-- Community sectors and verification. Sector (purpose) and verification (what has been checked, by whom)
-- are separate: choosing a sector never grants verification.

ALTER TABLE circle ADD COLUMN sector VARCHAR(16)
    CHECK (sector IS NULL OR sector IN ('GOVERNMENT', 'JOBS', 'EDUCATION', 'BUSINESS'));
ALTER TABLE circle ADD COLUMN verification_status VARCHAR(16) NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (verification_status IN ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED', 'REVOKED', 'EXPIRED'));
ALTER TABLE circle ADD COLUMN verification_level VARCHAR(24)
    CHECK (verification_level IS NULL OR verification_level IN ('COMMUNITY_IDENTITY', 'ORGANIZATION_IDENTITY', 'OFFICIAL_AUTHORIZATION'));
-- The sector the verification was granted for; a later sector change flags the community for review.
ALTER TABLE circle ADD COLUMN verified_sector VARCHAR(16);
ALTER TABLE circle ADD COLUMN verified_org_name VARCHAR(120);
ALTER TABLE circle ADD COLUMN verified_at TIMESTAMPTZ;
ALTER TABLE circle ADD COLUMN verification_expires_at TIMESTAMPTZ;
ALTER TABLE circle ADD COLUMN verified_by UUID;
ALTER TABLE circle ADD COLUMN verification_review_needed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE circle ADD COLUMN expiry_notified_at TIMESTAMPTZ;
CREATE INDEX idx_circle_sector ON circle (sector) WHERE deleted_at IS NULL;
CREATE INDEX idx_circle_verification ON circle (verification_status, verification_expires_at) WHERE deleted_at IS NULL;

-- Platform roles for people (not the operator token): who may review verification requests.
-- VERIFICATION_ADMIN may also grant OFFICIAL_AUTHORIZATION and reinstate suspended verification.
CREATE TABLE platform_role (
    user_id    UUID        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    role       VARCHAR(32) NOT NULL CHECK (role IN ('VERIFICATION_REVIEWER', 'VERIFICATION_ADMIN')),
    granted_at TIMESTAMPTZ NOT NULL,
    note       VARCHAR(200),
    PRIMARY KEY (user_id, role)
);

CREATE TABLE community_verification_request (
    id                    UUID PRIMARY KEY,
    circle_id             UUID         NOT NULL REFERENCES circle (id) ON DELETE CASCADE,
    applicant_id          UUID         NOT NULL,
    sector                VARCHAR(16)  NOT NULL CHECK (sector IN ('GOVERNMENT', 'JOBS', 'EDUCATION', 'BUSINESS')),
    requested_level       VARCHAR(24)  NOT NULL CHECK (requested_level IN ('COMMUNITY_IDENTITY', 'ORGANIZATION_IDENTITY', 'OFFICIAL_AUTHORIZATION')),
    status                VARCHAR(16)  NOT NULL CHECK (status IN ('DRAFT', 'PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
    org_name              VARCHAR(120) NOT NULL,
    org_type              VARCHAR(60)  NOT NULL,
    applicant_relationship VARCHAR(120) NOT NULL,
    contact_email         VARCHAR(160),
    contact_phone         VARCHAR(20),
    website               VARCHAR(200),
    applicant_note        VARCHAR(1000),
    declaration_at        TIMESTAMPTZ  NOT NULL,
    info_request          VARCHAR(1000),
    applicant_response    VARCHAR(1000),
    approved_level        VARCHAR(24),
    reviewer_id           UUID,
    decision_reason       VARCHAR(500),
    reviewer_notes        VARCHAR(1000),
    created_at            TIMESTAMPTZ  NOT NULL,
    submitted_at          TIMESTAMPTZ,
    decided_at            TIMESTAMPTZ,
    updated_at            TIMESTAMPTZ  NOT NULL,
    version               BIGINT       NOT NULL DEFAULT 0
);
CREATE INDEX idx_cvr_circle ON community_verification_request (circle_id, created_at DESC);
CREATE INDEX idx_cvr_status ON community_verification_request (status, submitted_at);
-- At most one open request per community (duplicate submissions are refused).
CREATE UNIQUE INDEX uq_cvr_open_per_circle ON community_verification_request (circle_id)
    WHERE status IN ('DRAFT', 'PENDING', 'NEEDS_INFO');

-- Supporting documents. Stored privately (never a public URL); readable only by the applicant and reviewers.
CREATE TABLE community_verification_evidence (
    id           UUID PRIMARY KEY,
    request_id   UUID         NOT NULL REFERENCES community_verification_request (id) ON DELETE CASCADE,
    file_name    VARCHAR(160) NOT NULL,
    content_type VARCHAR(40)  NOT NULL,
    size_bytes   INT          NOT NULL,
    sha256       VARCHAR(64)  NOT NULL,
    data         BYTEA        NOT NULL,
    uploaded_by  UUID         NOT NULL,
    created_at   TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_cve_request ON community_verification_evidence (request_id);

-- Auditable history of every verification decision and state change for a community.
CREATE TABLE community_verification_event (
    id          UUID PRIMARY KEY,
    circle_id   UUID        NOT NULL REFERENCES circle (id) ON DELETE CASCADE,
    request_id  UUID,
    actor_id    UUID,
    action      VARCHAR(32) NOT NULL,
    from_status VARCHAR(16),
    to_status   VARCHAR(16),
    level       VARCHAR(24),
    sector      VARCHAR(16),
    reason      VARCHAR(500),
    created_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_cvev_circle ON community_verification_event (circle_id, created_at DESC);
