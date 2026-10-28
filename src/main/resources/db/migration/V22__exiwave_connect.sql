-- ExiWave Connect + Admin Console: organizations (tenants), memberships, platform administrators,
-- workflows (versioned definitions), a DB-backed execution engine, connectors, services, API keys.
-- Every organization-owned row carries org_id; services always filter by it (see docs/exiwave/ARCHITECTURE_DECISIONS.md).
-- JSON documents are stored as TEXT (validated and size-capped in the application layer).

-- ---------------------------------------------------------------- platform administrators
CREATE TABLE platform_admin (
    user_id    UUID PRIMARY KEY REFERENCES app_user (id),
    role       VARCHAR(24) NOT NULL,                       -- SUPER_ADMIN | PLATFORM_ADMIN
    granted_by UUID,
    granted_at TIMESTAMPTZ NOT NULL
);

-- ---------------------------------------------------------------- organizations
CREATE TABLE organization (
    id          UUID PRIMARY KEY,
    name        VARCHAR(120) NOT NULL,
    slug        VARCHAR(64)  NOT NULL UNIQUE,
    category    VARCHAR(24)  NOT NULL,                     -- GOVERNMENT | MUNICIPAL | PUBLIC_SERVICES | INSTITUTION | ENTERPRISE | OTHER
    status      VARCHAR(16)  NOT NULL,                     -- ACTIVE | SUSPENDED | ARCHIVED
    description VARCHAR(500) NOT NULL DEFAULT '',
    settings    TEXT         NOT NULL DEFAULT '{}',
    created_by  UUID,
    created_at  TIMESTAMPTZ  NOT NULL,
    updated_at  TIMESTAMPTZ  NOT NULL,
    version     BIGINT       NOT NULL DEFAULT 0
);
CREATE INDEX idx_org_status ON organization (status);
CREATE INDEX idx_org_name ON organization (lower(name));

CREATE TABLE org_member (
    org_id     UUID        NOT NULL REFERENCES organization (id),
    user_id    UUID        NOT NULL REFERENCES app_user (id),
    role       VARCHAR(16) NOT NULL,                       -- ORG_ADMIN | BUILDER | OPERATOR | VIEWER
    status     VARCHAR(16) NOT NULL,                       -- ACTIVE | REVOKED
    added_by   UUID,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (org_id, user_id)
);
CREATE INDEX idx_org_member_user ON org_member (user_id, status);

CREATE TABLE org_invitation (
    id          UUID PRIMARY KEY,
    org_id      UUID        NOT NULL REFERENCES organization (id),
    phone_hash  VARCHAR(64) NOT NULL,
    phone_hint  VARCHAR(8)  NOT NULL,                      -- last digits only, for display
    role        VARCHAR(16) NOT NULL,
    status      VARCHAR(16) NOT NULL,                      -- PENDING | ACCEPTED | REVOKED | EXPIRED
    invited_by  UUID,
    created_at  TIMESTAMPTZ NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ
);
CREATE INDEX idx_org_invitation_phone ON org_invitation (phone_hash, status);
CREATE INDEX idx_org_invitation_org ON org_invitation (org_id, status);

-- Audit events can now be attributed to an organization (null = platform-level / messaging).
ALTER TABLE audit_event ADD COLUMN org_id UUID;
CREATE INDEX idx_audit_org_time ON audit_event (org_id, occurred_at DESC) WHERE org_id IS NOT NULL;
CREATE INDEX idx_audit_outcome_time ON audit_event (outcome, occurred_at DESC);

-- ---------------------------------------------------------------- connectors (systems & integrations)
CREATE TABLE connector (
    id                UUID PRIMARY KEY,
    org_id            UUID         NOT NULL REFERENCES organization (id),
    name              VARCHAR(120) NOT NULL,
    type              VARCHAR(24)  NOT NULL,               -- HTTP_API | SMTP_EMAIL | SMS_GATEWAY | SANDBOX
    mode              VARCHAR(16)  NOT NULL,               -- LIVE | SANDBOX
    base_url          VARCHAR(500),
    auth_type         VARCHAR(24)  NOT NULL,               -- NONE | API_KEY_HEADER | BEARER | BASIC
    auth_header       VARCHAR(64),
    secret_ciphertext VARCHAR(2048),                       -- AES-256-GCM, never returned to clients
    config            TEXT         NOT NULL DEFAULT '{}',
    status            VARCHAR(16)  NOT NULL,               -- UNVERIFIED | CONNECTED | FAILING | DISABLED
    last_checked_at   TIMESTAMPTZ,
    last_success_at   TIMESTAMPTZ,
    last_error        VARCHAR(500),
    created_by        UUID,
    created_at        TIMESTAMPTZ  NOT NULL,
    updated_at        TIMESTAMPTZ  NOT NULL,
    version           BIGINT       NOT NULL DEFAULT 0
);
CREATE INDEX idx_connector_org ON connector (org_id, status);

CREATE TABLE connector_call (
    id             UUID PRIMARY KEY,
    org_id         UUID        NOT NULL,
    connector_id   UUID        NOT NULL REFERENCES connector (id),
    execution_id   UUID,
    node_id        VARCHAR(64),
    purpose        VARCHAR(16) NOT NULL,                   -- HEALTH_CHECK | WORKFLOW
    method         VARCHAR(8)  NOT NULL,
    path           VARCHAR(300) NOT NULL,                  -- path only; query strings are never stored
    status_code    INTEGER,
    outcome        VARCHAR(16) NOT NULL,                   -- SUCCESS | HTTP_ERROR | TIMEOUT | NETWORK_ERROR | BLOCKED | SIMULATED
    error          VARCHAR(500),
    duration_ms    BIGINT      NOT NULL,
    response_bytes INTEGER,
    created_at     TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_connector_call ON connector_call (connector_id, created_at DESC);
CREATE INDEX idx_connector_call_org ON connector_call (org_id, created_at DESC);

-- ---------------------------------------------------------------- workflows
CREATE TABLE workflow (
    id                  UUID PRIMARY KEY,
    org_id              UUID         NOT NULL REFERENCES organization (id),
    name                VARCHAR(120) NOT NULL,
    description         VARCHAR(500) NOT NULL DEFAULT '',
    status              VARCHAR(20)  NOT NULL,             -- DRAFT | PENDING_APPROVAL | PUBLISHED | DISABLED | ARCHIVED
    draft_definition    TEXT         NOT NULL,
    draft_dirty         BOOLEAN      NOT NULL DEFAULT TRUE, -- draft differs from the published version
    trigger_type        VARCHAR(24),
    current_version_id  UUID,
    current_version_no  INTEGER      NOT NULL DEFAULT 0,
    schedule_interval_s INTEGER,                           -- for SCHEDULE triggers on the published version
    next_run_at         TIMESTAMPTZ,
    webhook_token       VARCHAR(64) UNIQUE,                 -- public id of the webhook endpoint
    webhook_secret_ct   VARCHAR(512),                       -- AES-GCM HMAC signing secret
    owner_id            UUID,
    created_at          TIMESTAMPTZ  NOT NULL,
    updated_at          TIMESTAMPTZ  NOT NULL,
    version             BIGINT       NOT NULL DEFAULT 0
);
CREATE INDEX idx_workflow_org ON workflow (org_id, status, updated_at DESC);
CREATE INDEX idx_workflow_schedule ON workflow (next_run_at) WHERE status = 'PUBLISHED' AND next_run_at IS NOT NULL;

CREATE TABLE workflow_version (
    id           UUID PRIMARY KEY,
    workflow_id  UUID         NOT NULL REFERENCES workflow (id),
    org_id       UUID         NOT NULL,
    version_no   INTEGER      NOT NULL,
    definition   TEXT         NOT NULL,
    notes        VARCHAR(300) NOT NULL DEFAULT '',
    published_by UUID,
    published_at TIMESTAMPTZ  NOT NULL,
    UNIQUE (workflow_id, version_no)
);

CREATE TABLE workflow_execution (
    id              UUID PRIMARY KEY,
    org_id          UUID        NOT NULL,
    workflow_id     UUID        NOT NULL REFERENCES workflow (id),
    version_id      UUID,                                   -- null for test runs of the draft
    version_no      INTEGER     NOT NULL DEFAULT 0,
    trigger_type    VARCHAR(24) NOT NULL,
    status          VARCHAR(20) NOT NULL,                   -- QUEUED | RUNNING | SUCCEEDED | FAILED | CANCELLED | TIMED_OUT
    test_run        BOOLEAN     NOT NULL DEFAULT FALSE,
    idempotency_key VARCHAR(100),
    input           TEXT        NOT NULL DEFAULT '{}',
    output          TEXT,
    error_code      VARCHAR(48),
    error_message   VARCHAR(500),
    triggered_by    UUID,
    retry_of        UUID,
    cancel_requested BOOLEAN    NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL,
    started_at      TIMESTAMPTZ,
    finished_at     TIMESTAMPTZ,
    duration_ms     BIGINT,
    node_count      INTEGER     NOT NULL DEFAULT 0,
    definition      TEXT                                    -- snapshot of the draft for test runs (versions are immutable otherwise)
);
CREATE UNIQUE INDEX uq_execution_idem ON workflow_execution (workflow_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_execution_org_time ON workflow_execution (org_id, created_at DESC);
CREATE INDEX idx_execution_workflow_time ON workflow_execution (workflow_id, created_at DESC);
CREATE INDEX idx_execution_queue ON workflow_execution (created_at) WHERE status = 'QUEUED';
CREATE INDEX idx_execution_time ON workflow_execution (created_at);

CREATE TABLE node_execution (
    id           UUID PRIMARY KEY,
    execution_id UUID        NOT NULL REFERENCES workflow_execution (id),
    node_id      VARCHAR(64) NOT NULL,
    node_type    VARCHAR(32) NOT NULL,
    label        VARCHAR(120),
    status       VARCHAR(16) NOT NULL,                      -- SUCCEEDED | FAILED | SKIPPED
    attempts     INTEGER     NOT NULL,
    port         VARCHAR(16),                               -- branch taken (true/false/valid/invalid/error)
    output       TEXT,
    error        VARCHAR(500),
    started_at   TIMESTAMPTZ NOT NULL,
    finished_at  TIMESTAMPTZ NOT NULL,
    duration_ms  BIGINT      NOT NULL,
    seq          INTEGER     NOT NULL
);
CREATE INDEX idx_node_execution ON node_execution (execution_id, seq);

-- ---------------------------------------------------------------- services catalog + requests
CREATE TABLE service_definition (
    id            UUID PRIMARY KEY,
    org_id        UUID         NOT NULL REFERENCES organization (id),
    name          VARCHAR(120) NOT NULL,
    category      VARCHAR(32)  NOT NULL,                    -- CERTIFICATES | REGISTRATION | TRANSPORT | UTILITIES | HEALTHCARE | EDUCATION | MUNICIPAL | OTHER
    description   VARCHAR(500) NOT NULL DEFAULT '',
    status        VARCHAR(16)  NOT NULL,                    -- DRAFT | ACTIVE | INACTIVE
    form_schema   TEXT         NOT NULL DEFAULT '{"fields":[]}',
    workflow_id   UUID REFERENCES workflow (id),
    connector_id  UUID REFERENCES connector (id),
    created_by    UUID,
    created_at    TIMESTAMPTZ  NOT NULL,
    updated_at    TIMESTAMPTZ  NOT NULL,
    version       BIGINT       NOT NULL DEFAULT 0
);
CREATE INDEX idx_service_org ON service_definition (org_id, status);

CREATE TABLE service_request (
    id           UUID PRIMARY KEY,
    org_id       UUID         NOT NULL,
    service_id   UUID         NOT NULL REFERENCES service_definition (id),
    reference    VARCHAR(24)  NOT NULL UNIQUE,
    applicant_id UUID         REFERENCES app_user (id),
    data         TEXT         NOT NULL,
    status       VARCHAR(24)  NOT NULL,                     -- SUBMITTED | IN_REVIEW | APPROVED | REJECTED | COMPLETED | FAILED
    status_note  VARCHAR(300),
    execution_id UUID,
    created_at   TIMESTAMPTZ  NOT NULL,
    updated_at   TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_service_request_org ON service_request (org_id, created_at DESC);
CREATE INDEX idx_service_request_applicant ON service_request (applicant_id, created_at DESC);
CREATE INDEX idx_service_request_service ON service_request (service_id, created_at DESC);

-- ---------------------------------------------------------------- tasks (review tasks + support tickets)
CREATE TABLE connect_task (
    id           UUID PRIMARY KEY,
    org_id       UUID         NOT NULL,
    kind         VARCHAR(16)  NOT NULL,                     -- REVIEW | SUPPORT_TICKET
    title        VARCHAR(200) NOT NULL,
    details      VARCHAR(2000) NOT NULL DEFAULT '',
    priority     VARCHAR(8)   NOT NULL DEFAULT 'NORMAL',
    status       VARCHAR(16)  NOT NULL,                     -- OPEN | RESOLVED
    resolution   VARCHAR(500),
    execution_id UUID,
    node_id      VARCHAR(64),
    request_id   UUID,
    resolved_by  UUID,
    created_at   TIMESTAMPTZ  NOT NULL,
    updated_at   TIMESTAMPTZ  NOT NULL,
    UNIQUE (execution_id, node_id)
);
CREATE INDEX idx_connect_task_org ON connect_task (org_id, status, created_at DESC);

-- ---------------------------------------------------------------- notifications (email / sms / in-app)
CREATE TABLE connect_notification (
    id           UUID PRIMARY KEY,
    org_id       UUID         NOT NULL,
    channel      VARCHAR(12)  NOT NULL,                     -- EMAIL | SMS | IN_APP
    recipient    VARCHAR(200) NOT NULL,
    recipient_user_id UUID,
    subject      VARCHAR(200),
    body         VARCHAR(2000) NOT NULL,
    status       VARCHAR(16)  NOT NULL,                     -- SENT | SIMULATED | FAILED
    detail       VARCHAR(300),
    connector_id UUID,
    execution_id UUID,
    node_id      VARCHAR(64),
    read_at      TIMESTAMPTZ,
    created_at   TIMESTAMPTZ  NOT NULL,
    UNIQUE (execution_id, node_id)
);
CREATE INDEX idx_connect_notification_org ON connect_notification (org_id, created_at DESC);
CREATE INDEX idx_connect_notification_user ON connect_notification (recipient_user_id, created_at DESC) WHERE recipient_user_id IS NOT NULL;
CREATE INDEX idx_connect_notification_time ON connect_notification (created_at);

-- ---------------------------------------------------------------- API credentials
CREATE TABLE api_credential (
    id                UUID PRIMARY KEY,
    org_id            UUID         NOT NULL REFERENCES organization (id),
    name              VARCHAR(120) NOT NULL,
    key_prefix        VARCHAR(16)  NOT NULL,
    key_hash          VARCHAR(64)  NOT NULL UNIQUE,
    status            VARCHAR(16)  NOT NULL,                -- ACTIVE | REVOKED
    rate_limit_per_min INTEGER     NOT NULL DEFAULT 60,
    last_used_at      TIMESTAMPTZ,
    use_count         BIGINT       NOT NULL DEFAULT 0,
    created_by        UUID,
    created_at        TIMESTAMPTZ  NOT NULL,
    revoked_at        TIMESTAMPTZ,
    expires_at        TIMESTAMPTZ
);
CREATE INDEX idx_api_credential_org ON api_credential (org_id, status);

-- Engine liveness (one row per backend instance) for the System Health panel.
CREATE TABLE engine_heartbeat (
    instance_id  VARCHAR(100) PRIMARY KEY,
    beat_at      TIMESTAMPTZ  NOT NULL,
    started_at   TIMESTAMPTZ  NOT NULL,
    processed    BIGINT       NOT NULL DEFAULT 0
);
