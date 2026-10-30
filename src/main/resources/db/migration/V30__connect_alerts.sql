-- ExiWave Connect, Milestone 6: security / fraud alerts to linked customers. Additive only.

-- A customer who linked their ExiWave account to their customer number at a business (with a one-time code the
-- business gave them). Only linked customers receive alerts; either side can end the link.
CREATE TABLE customer_link (
    id                  UUID PRIMARY KEY,
    org_id              UUID         NOT NULL REFERENCES organization (id),
    business_account_id UUID         NOT NULL REFERENCES business_account (id),
    external_ref        VARCHAR(120) NOT NULL,
    user_id             UUID         NOT NULL REFERENCES app_user (id),
    status              VARCHAR(16)  NOT NULL,             -- ACTIVE | REVOKED
    created_at          TIMESTAMPTZ  NOT NULL,
    revoked_at          TIMESTAMPTZ,
    revoked_by          VARCHAR(16)                        -- CUSTOMER | ORGANIZATION
);
CREATE UNIQUE INDEX ux_customer_link_ref ON customer_link (business_account_id, external_ref) WHERE status = 'ACTIVE';
CREATE INDEX idx_customer_link_user ON customer_link (user_id, business_account_id) WHERE status = 'ACTIVE';
CREATE INDEX idx_customer_link_org ON customer_link (org_id, created_at DESC);

-- One-time link codes (stored hashed; 15 minutes; one use).
CREATE TABLE customer_link_code (
    code_hash           VARCHAR(64)  PRIMARY KEY,
    org_id              UUID         NOT NULL REFERENCES organization (id),
    business_account_id UUID         NOT NULL REFERENCES business_account (id),
    external_ref        VARCHAR(120) NOT NULL,
    created_at          TIMESTAMPTZ  NOT NULL,
    expires_at          TIMESTAMPTZ  NOT NULL,
    used_at             TIMESTAMPTZ
);
CREATE INDEX idx_customer_link_code_expiry ON customer_link_code (expires_at);

-- Alerts sent to linked customers. The message body is AES-GCM encrypted with the Connect secret key.
CREATE TABLE security_alert (
    id                  UUID PRIMARY KEY,
    org_id              UUID         NOT NULL REFERENCES organization (id),
    business_account_id UUID         NOT NULL REFERENCES business_account (id),
    link_id             UUID REFERENCES customer_link (id),
    user_id             UUID REFERENCES app_user (id),
    external_ref        VARCHAR(120) NOT NULL,
    event_ref           VARCHAR(120),
    severity            VARCHAR(8)   NOT NULL,             -- LOW | MEDIUM | HIGH | CRITICAL
    title               VARCHAR(120) NOT NULL,
    body_enc            TEXT,
    ask_confirmation    BOOLEAN      NOT NULL,
    status              VARCHAR(16)  NOT NULL,             -- SENT | CONFIRMED | DENIED | EXPIRED | NOT_DELIVERED
    not_delivered_reason VARCHAR(32),
    response_at         TIMESTAMPTZ,
    task_id             UUID REFERENCES connect_task (id),
    execution_id        UUID REFERENCES workflow_execution (id),
    node_id             VARCHAR(64),
    created_at          TIMESTAMPTZ  NOT NULL,
    expires_at          TIMESTAMPTZ  NOT NULL
);
CREATE UNIQUE INDEX ux_security_alert_step ON security_alert (execution_id, node_id) WHERE execution_id IS NOT NULL;
CREATE INDEX idx_security_alert_org ON security_alert (org_id, created_at DESC);
CREATE INDEX idx_security_alert_open ON security_alert (expires_at) WHERE status = 'SENT';
