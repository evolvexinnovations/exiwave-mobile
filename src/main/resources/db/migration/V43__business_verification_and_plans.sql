-- ExiWave Connect: business category ticks (verified by an ExiWave reviewer after automatic fraud checks),
-- paid plans (monthly / yearly, Razorpay) that a business needs before its workflows can be published, and
-- customer reports. Additive only.

ALTER TABLE business_account ADD COLUMN category          VARCHAR(24);
ALTER TABLE business_account ADD COLUMN tick_status       VARCHAR(16) NOT NULL DEFAULT 'UNVERIFIED';
ALTER TABLE business_account ADD COLUMN tick_expires_at   TIMESTAMPTZ;
ALTER TABLE business_account ADD COLUMN plan_interval     VARCHAR(8);
ALTER TABLE business_account ADD COLUMN plan_expires_at   TIMESTAMPTZ;
ALTER TABLE business_account ADD COLUMN plan_notified_at  TIMESTAMPTZ;
ALTER TABLE business_account ADD CONSTRAINT chk_business_tick_status
    CHECK (tick_status IN ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED', 'REVOKED', 'EXPIRED'));
-- Accounts verified by hand before this release keep their badge (as a reviewed tick for one year).
UPDATE business_account SET tick_status = 'VERIFIED', tick_expires_at = now() + interval '365 days' WHERE verified;

-- A verification request for a business account's category tick.
CREATE TABLE business_verification_request (
    id                  UUID PRIMARY KEY,
    business_account_id UUID          NOT NULL REFERENCES business_account (id) ON DELETE CASCADE,
    org_id              UUID          NOT NULL REFERENCES organization (id),
    applicant_id        UUID          NOT NULL,
    category            VARCHAR(24)   NOT NULL,
    status              VARCHAR(16)   NOT NULL,   -- DRAFT | PENDING | NEEDS_INFO | APPROVED | REJECTED | WITHDRAWN
    legal_name          VARCHAR(160)  NOT NULL,
    registration_type   VARCHAR(16)   NOT NULL,   -- GSTIN | CIN | LLPIN | UDYAM | SHOP | TRUST | GOVT | OTHER
    registration_number VARCHAR(40),
    contact_email       VARCHAR(160),
    website             VARCHAR(200),
    address             VARCHAR(300),
    applicant_note      VARCHAR(1000),
    declaration_at      TIMESTAMPTZ   NOT NULL,
    risk_score          INT           NOT NULL DEFAULT 0,
    risk_flags          VARCHAR(2000) NOT NULL DEFAULT '',
    info_request        VARCHAR(1000),
    applicant_response  VARCHAR(1000),
    reviewer_id         UUID,
    decision_reason     VARCHAR(500),
    reviewer_notes      VARCHAR(1000),
    created_at          TIMESTAMPTZ   NOT NULL,
    submitted_at        TIMESTAMPTZ,
    decided_at          TIMESTAMPTZ,
    updated_at          TIMESTAMPTZ   NOT NULL,
    version             BIGINT        NOT NULL DEFAULT 0
);
CREATE INDEX idx_bvr_business ON business_verification_request (business_account_id, created_at DESC);
CREATE INDEX idx_bvr_queue ON business_verification_request (status, submitted_at);
-- One open request per business account at a time.
CREATE UNIQUE INDEX ux_bvr_open ON business_verification_request (business_account_id) WHERE status IN ('DRAFT', 'PENDING', 'NEEDS_INFO');

CREATE TABLE business_verification_evidence (
    id           UUID PRIMARY KEY,
    request_id   UUID         NOT NULL REFERENCES business_verification_request (id) ON DELETE CASCADE,
    file_name    VARCHAR(160) NOT NULL,
    content_type VARCHAR(40)  NOT NULL,
    size_bytes   INT          NOT NULL,
    sha256       VARCHAR(64)  NOT NULL,
    data         BYTEA        NOT NULL,
    uploaded_by  UUID         NOT NULL,
    created_at   TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_bve_request ON business_verification_evidence (request_id);
-- Fraud check: the same document used for two different businesses.
CREATE INDEX idx_bve_sha ON business_verification_evidence (sha256);

-- Official work email proof for a business (only the domain and a keyed hash of the address are kept).
CREATE TABLE business_email_check (
    id                  UUID PRIMARY KEY,
    business_account_id UUID         NOT NULL REFERENCES business_account (id) ON DELETE CASCADE,
    user_id             UUID         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    email_domain        VARCHAR(255) NOT NULL,
    email_hash          VARCHAR(64)  NOT NULL,
    category            VARCHAR(24)  NOT NULL,
    code_hash           VARCHAR(64)  NOT NULL,
    attempts            INT          NOT NULL DEFAULT 0,
    expires_at          TIMESTAMPTZ  NOT NULL,
    verified_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_bec_business ON business_email_check (business_account_id, created_at DESC);
CREATE INDEX idx_bec_user ON business_email_check (user_id, created_at);
CREATE INDEX idx_bec_domain ON business_email_check (email_domain) WHERE verified_at IS NOT NULL;

-- History of every tick decision / state change (shown to reviewers).
CREATE TABLE business_verification_event (
    id                  UUID PRIMARY KEY,
    business_account_id UUID        NOT NULL REFERENCES business_account (id) ON DELETE CASCADE,
    request_id          UUID,
    actor_id            UUID,
    action              VARCHAR(32) NOT NULL,
    from_status         VARCHAR(16),
    to_status           VARCHAR(16),
    reason              VARCHAR(500),
    created_at          TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_bvev_business ON business_verification_event (business_account_id, created_at DESC);

-- Plan payments. Amounts come from the server's price list, never from the client; a payment counts only
-- after its Razorpay signature checked out (checkout handler) or a signed webhook confirmed it.
CREATE TABLE business_plan_payment (
    id                  UUID PRIMARY KEY,
    org_id              UUID         NOT NULL REFERENCES organization (id),
    business_account_id UUID         NOT NULL REFERENCES business_account (id) ON DELETE CASCADE,
    plan_interval       VARCHAR(8)   NOT NULL,     -- MONTHLY | YEARLY
    amount_paise        BIGINT       NOT NULL,
    currency            VARCHAR(3)   NOT NULL,
    provider            VARCHAR(16)  NOT NULL,     -- RAZORPAY | COMPLIMENTARY
    provider_order_id   VARCHAR(64),
    provider_payment_id VARCHAR(64),
    status              VARCHAR(12)  NOT NULL,     -- CREATED | PAID | FAILED
    period_start        TIMESTAMPTZ,
    period_end          TIMESTAMPTZ,
    created_by          UUID         NOT NULL,
    note                VARCHAR(300),
    created_at          TIMESTAMPTZ  NOT NULL,
    paid_at             TIMESTAMPTZ,
    version             BIGINT       NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX ux_bpp_order ON business_plan_payment (provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE UNIQUE INDEX ux_bpp_payment ON business_plan_payment (provider_payment_id) WHERE provider_payment_id IS NOT NULL;
CREATE INDEX idx_bpp_business ON business_plan_payment (business_account_id, created_at DESC);

-- App users reporting a business (scam, impersonation, spam, …). One open report per user and business.
CREATE TABLE business_report (
    id                  UUID PRIMARY KEY,
    business_account_id UUID         NOT NULL REFERENCES business_account (id) ON DELETE CASCADE,
    reporter_id         UUID         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    reason              VARCHAR(24)  NOT NULL,     -- SCAM | IMPERSONATION | SPAM | ABUSE | OTHER
    note                VARCHAR(500),
    status              VARCHAR(12)  NOT NULL,     -- OPEN | DISMISSED | ACTIONED
    created_at          TIMESTAMPTZ  NOT NULL
);
CREATE UNIQUE INDEX ux_business_report_open ON business_report (business_account_id, reporter_id) WHERE status = 'OPEN';
CREATE INDEX idx_business_report_recent ON business_report (business_account_id, created_at DESC);
