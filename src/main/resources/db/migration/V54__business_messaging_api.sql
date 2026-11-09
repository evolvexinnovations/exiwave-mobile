-- Business Messaging API: a business's own software (bank, hospital, shop website) sends messages to its customers in
-- ExiWave — only to customers who opted in — and receives their replies on a signed webhook.

-- Opt-in: the customer sent "ALLOW UPDATES" (or tapped Allow updates); "STOP UPDATES" ends it.
ALTER TABLE business_customer ADD COLUMN updates_opted_in_at TIMESTAMPTZ;
ALTER TABLE business_customer ADD COLUMN updates_opted_out_at TIMESTAMPTZ;

-- Every API message: who, when and the outcome (never the text — that is end-to-end encrypted to the customer).
CREATE TABLE connect_api_message (
    id                  UUID PRIMARY KEY,
    org_id              UUID        NOT NULL REFERENCES organization (id),
    business_account_id UUID        NOT NULL REFERENCES business_account (id),
    customer_user_id    UUID        REFERENCES app_user (id),
    api_key_id          UUID,
    idempotency_key     VARCHAR(100),
    status              VARCHAR(16) NOT NULL,   -- SENT | NOT_ALLOWED | NO_DEVICES
    created_at          TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX ux_api_message_idem ON connect_api_message (org_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_api_message_org_time ON connect_api_message (org_id, created_at DESC);
CREATE INDEX idx_api_message_customer ON connect_api_message (business_account_id, customer_user_id, created_at DESC);

-- Where an organization wants customer replies / button taps / opt-ins delivered (one URL per organization).
CREATE TABLE connect_org_webhook (
    org_id        UUID PRIMARY KEY REFERENCES organization (id),
    url           VARCHAR(500) NOT NULL,
    secret_enc    TEXT         NOT NULL,
    active        BOOLEAN      NOT NULL DEFAULT TRUE,
    last_status   VARCHAR(40),
    last_at       TIMESTAMPTZ,
    created_at    TIMESTAMPTZ  NOT NULL,
    updated_at    TIMESTAMPTZ  NOT NULL
);
