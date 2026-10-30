-- ExiWave Connect, Milestone 3: live business chats. Additive only.

-- Which business account a published conversation workflow answers for (from its trigger; set on publish).
ALTER TABLE workflow ADD COLUMN business_account_id UUID REFERENCES business_account (id);
CREATE INDEX idx_workflow_business ON workflow (business_account_id, status) WHERE business_account_id IS NOT NULL;
UPDATE workflow w SET business_account_id = b.id
  FROM workflow_version v, business_account b
 WHERE v.id = w.current_version_id AND b.org_id = w.org_id
   AND w.trigger_type IN ('TRIGGER_GREETING', 'TRIGGER_KEYWORD', 'TRIGGER_MESSAGE', 'TRIGGER_MENU_SELECTION')
   AND v.definition LIKE '%' || b.id::text || '%';

-- One customer's chat with one business, following one pinned workflow version.
-- The working state (answers the customer gave, menu token) is AES-GCM encrypted with the Connect secret key.
CREATE TABLE connect_conversation (
    id                  UUID PRIMARY KEY,
    org_id              UUID         NOT NULL REFERENCES organization (id),
    business_account_id UUID         NOT NULL REFERENCES business_account (id),
    customer_user_id    UUID         NOT NULL REFERENCES app_user (id),
    workflow_id         UUID         NOT NULL REFERENCES workflow (id),
    version_id          UUID         NOT NULL REFERENCES workflow_version (id),
    version_no          INT          NOT NULL,
    execution_id        UUID         NOT NULL REFERENCES workflow_execution (id),
    status              VARCHAR(16)  NOT NULL,              -- ACTIVE | HANDOFF | ENDED | FAILED | EXPIRED | CLOSED
    end_reason          VARCHAR(24),
    waiting_node        VARCHAR(64),
    state_enc           TEXT,
    turns               INT          NOT NULL DEFAULT 0,
    handoff_task_id     UUID REFERENCES connect_task (id),
    started_at          TIMESTAMPTZ  NOT NULL,
    last_inbound_at     TIMESTAMPTZ  NOT NULL,
    last_outbound_at    TIMESTAMPTZ,
    expires_at          TIMESTAMPTZ  NOT NULL,
    ended_at            TIMESTAMPTZ,
    version             BIGINT       NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX ux_conversation_open ON connect_conversation (business_account_id, customer_user_id) WHERE status IN ('ACTIVE', 'HANDOFF');
CREATE INDEX idx_conversation_org_time ON connect_conversation (org_id, last_inbound_at DESC);
CREATE INDEX idx_conversation_open_expiry ON connect_conversation (expires_at) WHERE status IN ('ACTIVE', 'HANDOFF');
CREATE INDEX idx_conversation_task ON connect_conversation (handoff_task_id) WHERE handoff_task_id IS NOT NULL;
CREATE INDEX idx_conversation_execution ON connect_conversation (execution_id);

-- Messages kept ONLY while a person handles the chat (handoff): what the customer wrote after the handoff and what
-- staff replied, so the team can read and answer it in the console. Encrypted; purged 30 days after the chat closes.
CREATE TABLE connect_conversation_message (
    id              UUID PRIMARY KEY,
    conversation_id UUID        NOT NULL REFERENCES connect_conversation (id) ON DELETE CASCADE,
    direction       VARCHAR(8)  NOT NULL,                  -- IN | OUT
    author_user_id  UUID,                                  -- staff member for OUT
    body_enc        TEXT        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_conversation_message ON connect_conversation_message (conversation_id, created_at);

-- Customers who wrote to a business: the 24-hour reply window (a business may answer someone who wrote to it even if
-- that person only accepts messages from contacts) and whether the automated-assistant disclosure was shown.
CREATE TABLE business_customer (
    business_account_id UUID        NOT NULL REFERENCES business_account (id),
    customer_user_id    UUID        NOT NULL REFERENCES app_user (id),
    first_inbound_at    TIMESTAMPTZ NOT NULL,
    last_inbound_at     TIMESTAMPTZ NOT NULL,
    disclosed_at        TIMESTAMPTZ,
    PRIMARY KEY (business_account_id, customer_user_id)
);
CREATE INDEX idx_business_customer_reverse ON business_customer (customer_user_id, business_account_id);
