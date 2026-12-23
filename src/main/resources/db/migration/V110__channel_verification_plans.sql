-- 23 Dec 2026 (owner mockup screens 5–6): paid channel verification — Monthly ₹499 / Yearly ₹4,999.
-- Paying files a priority request in the existing reviewer queue (channel_verification_request); an approved paid
-- request verifies the channel until the plan's end (channel.verified_until). A daily job removes expired badges.
ALTER TABLE channel ADD COLUMN verified_until TIMESTAMPTZ;
ALTER TABLE channel ADD COLUMN verified_plan VARCHAR(8);

ALTER TABLE channel_verification_request ADD COLUMN plan VARCHAR(8);
ALTER TABLE channel_verification_request ADD COLUMN payment_id UUID;

CREATE TABLE channel_verification_payment (
    id                  UUID PRIMARY KEY,
    channel_id          UUID         NOT NULL REFERENCES channel(id) ON DELETE CASCADE,
    user_id             UUID         NOT NULL,
    plan                VARCHAR(8)   NOT NULL CHECK (plan IN ('MONTHLY', 'YEARLY')),
    amount_paise        BIGINT       NOT NULL,
    currency            VARCHAR(3)   NOT NULL,
    provider            VARCHAR(16)  NOT NULL,
    provider_order_id   VARCHAR(64)  NOT NULL UNIQUE,
    provider_payment_id VARCHAR(64),
    -- AWAITING (order made) → PAID (money received) → USED (request filed / renewal applied) | REFUND_DUE (request rejected)
    status              VARCHAR(12)  NOT NULL CHECK (status IN ('AWAITING', 'PAID', 'USED', 'REFUND_DUE')),
    request_id          UUID,
    created_at          TIMESTAMPTZ  NOT NULL,
    paid_at             TIMESTAMPTZ
);
CREATE INDEX idx_channel_verif_payment_channel ON channel_verification_payment (channel_id, created_at DESC);
