-- Approval steps that pause a workflow until people decide (G8). One approval per execution + step; one row per
-- approver. A decision is written once (decision + decided_at) and never changed; every decision is also audited.
CREATE TABLE connect_approval (
    id              uuid PRIMARY KEY,
    org_id          uuid NOT NULL REFERENCES organization(id),
    execution_id    uuid NOT NULL REFERENCES workflow_execution(id),
    workflow_id     uuid NOT NULL,
    node_id         varchar(64) NOT NULL,
    title           varchar(200) NOT NULL,
    details         varchar(2000),
    mode            varchar(8) NOT NULL,           -- ANY | ALL
    status          varchar(16) NOT NULL,          -- PENDING | APPROVED | REJECTED | CANCELLED | EXPIRED
    requested_by    uuid,
    allow_self      boolean NOT NULL DEFAULT false,
    deadline_at     timestamptz NOT NULL,
    escalate_at     timestamptz,
    escalated_at    timestamptz,
    created_at      timestamptz NOT NULL,
    decided_at      timestamptz,
    CONSTRAINT uq_approval_step UNIQUE (execution_id, node_id)
);
CREATE INDEX idx_approval_org_status ON connect_approval (org_id, status, created_at DESC);
CREATE INDEX idx_approval_due ON connect_approval (deadline_at) WHERE status = 'PENDING';

CREATE TABLE connect_approval_approver (
    approval_id     uuid NOT NULL REFERENCES connect_approval(id) ON DELETE CASCADE,
    user_id         uuid NOT NULL,
    decision        varchar(12),                   -- APPROVED | REJECTED | DELEGATED (null = not decided)
    comment         varchar(1000),
    decided_at      timestamptz,
    delegated_from  uuid,
    created_at      timestamptz NOT NULL,
    PRIMARY KEY (approval_id, user_id)
);
CREATE INDEX idx_approver_user ON connect_approval_approver (user_id) WHERE decision IS NULL;
