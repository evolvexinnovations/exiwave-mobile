-- ExiWave Connect, Milestone 1: business accounts (an organization's identity inside the ExiWave app),
-- organization profile, new org roles. Additive only.

-- A business account is an app_user of type BUSINESS (no phone, never signs in) served by one hosted agent device.
ALTER TABLE app_user ADD COLUMN account_type VARCHAR(16) NOT NULL DEFAULT 'PERSON';
ALTER TABLE app_user ADD CONSTRAINT chk_app_user_account_type CHECK (account_type IN ('PERSON', 'BUSINESS'));

-- New org roles (ORG_OWNER, PUBLISHER, INTEGRATION_ADMIN, SUPPORT_AGENT, AUDITOR); INTEGRATION_ADMIN is 17 chars.
ALTER TABLE org_member ALTER COLUMN role TYPE VARCHAR(24);
ALTER TABLE org_invitation ALTER COLUMN role TYPE VARCHAR(24);

-- Organization profile.
ALTER TABLE organization ADD COLUMN industry VARCHAR(24);
ALTER TABLE organization ADD COLUMN logo_url VARCHAR(500);
ALTER TABLE organization ADD COLUMN website VARCHAR(300);
ALTER TABLE organization ADD COLUMN contact_email VARCHAR(255);
ALTER TABLE organization ADD COLUMN contact_phone VARCHAR(24);
-- Comma-separated host names that catalog links / checkout URLs may point to (https only).
ALTER TABLE organization ADD COLUMN allowed_link_domains VARCHAR(1000) NOT NULL DEFAULT '';

CREATE TABLE business_account (
    id              UUID PRIMARY KEY,
    org_id          UUID         NOT NULL REFERENCES organization (id),
    user_id         UUID         NOT NULL UNIQUE REFERENCES app_user (id),
    agent_device_id UUID         NOT NULL UNIQUE REFERENCES device (id),
    handle          VARCHAR(30)  NOT NULL,
    display_name    VARCHAR(80)  NOT NULL,
    about           VARCHAR(200) NOT NULL DEFAULT '',
    status          VARCHAR(16)  NOT NULL,                 -- ACTIVE | PAUSED | SUSPENDED
    verified        BOOLEAN      NOT NULL DEFAULT FALSE,
    verified_at     TIMESTAMPTZ,
    verified_by     UUID,
    created_by      UUID,
    created_at      TIMESTAMPTZ  NOT NULL,
    updated_at      TIMESTAMPTZ  NOT NULL,
    version         BIGINT       NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX ux_business_account_handle ON business_account (lower(handle));
CREATE INDEX idx_business_account_org ON business_account (org_id);
CREATE INDEX idx_business_account_directory ON business_account (verified, status, lower(display_name));

-- Private keys of the hosted agent device, AES-GCM encrypted with the Connect secret key (never stored in clear).
-- One row per signed-prekey version so messages sealed to the previous version still open after a rotation.
CREATE TABLE business_agent_key (
    business_account_id UUID        NOT NULL REFERENCES business_account (id),
    key_version         INT         NOT NULL,
    secrets_enc         TEXT        NOT NULL,
    status              VARCHAR(16) NOT NULL,              -- ACTIVE | RETIRED
    created_at          TIMESTAMPTZ NOT NULL,
    retired_at          TIMESTAMPTZ,
    PRIMARY KEY (business_account_id, key_version)
);
CREATE UNIQUE INDEX ux_business_agent_key_active ON business_agent_key (business_account_id) WHERE status = 'ACTIVE';
