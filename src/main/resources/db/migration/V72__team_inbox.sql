-- Team inbox (G6): departments, assignment, tags, private notes, SLA tracking, agent availability and an event history.
-- Additive only: existing conversations keep working; new columns are nullable or defaulted.
CREATE TABLE connect_department (
    id                  uuid PRIMARY KEY,
    org_id              uuid NOT NULL REFERENCES organization(id),
    name                varchar(60) NOT NULL,
    first_response_mins int,
    resolution_mins     int,
    lead_user_id        uuid,
    created_at          timestamptz NOT NULL
);
CREATE UNIQUE INDEX ux_department_name ON connect_department (org_id, lower(name));

CREATE TABLE connect_department_member (
    department_id uuid NOT NULL REFERENCES connect_department(id) ON DELETE CASCADE,
    user_id       uuid NOT NULL,
    PRIMARY KEY (department_id, user_id)
);

CREATE TABLE connect_inbox_settings (
    org_id              uuid PRIMARY KEY REFERENCES organization(id),
    days                varchar(40) NOT NULL DEFAULT 'MON,TUE,WED,THU,FRI,SAT',
    start_time          varchar(5)  NOT NULL DEFAULT '09:00',
    end_time            varchar(5)  NOT NULL DEFAULT '18:00',
    time_zone           varchar(40) NOT NULL DEFAULT 'Asia/Kolkata',
    first_response_mins int NOT NULL DEFAULT 30,
    resolution_mins     int NOT NULL DEFAULT 480,
    escalate_on_breach  boolean NOT NULL DEFAULT true,
    updated_at          timestamptz NOT NULL
);

ALTER TABLE connect_conversation ADD COLUMN assignee_user_id uuid;
ALTER TABLE connect_conversation ADD COLUMN department_id uuid REFERENCES connect_department(id) ON DELETE SET NULL;
ALTER TABLE connect_conversation ADD COLUMN priority varchar(8) NOT NULL DEFAULT 'NORMAL';
ALTER TABLE connect_conversation ADD COLUMN first_response_at timestamptz;
ALTER TABLE connect_conversation ADD COLUMN sla_first_due_at timestamptz;
ALTER TABLE connect_conversation ADD COLUMN sla_resolution_due_at timestamptz;
ALTER TABLE connect_conversation ADD COLUMN sla_first_breached_at timestamptz;
ALTER TABLE connect_conversation ADD COLUMN sla_resolution_breached_at timestamptz;
ALTER TABLE connect_conversation ADD COLUMN escalated_at timestamptz;
CREATE INDEX idx_conversation_assignee ON connect_conversation (org_id, assignee_user_id) WHERE status IN ('ACTIVE', 'HANDOFF');
CREATE INDEX idx_conversation_handoff_open ON connect_conversation (org_id, handoff_at) WHERE status = 'HANDOFF';
CREATE INDEX idx_conversation_org_started ON connect_conversation (org_id, started_at);

CREATE TABLE connect_tag (
    id         uuid PRIMARY KEY,
    org_id     uuid NOT NULL REFERENCES organization(id),
    name       varchar(40) NOT NULL,
    color      varchar(16) NOT NULL DEFAULT 'blue',
    created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX ux_tag_name ON connect_tag (org_id, lower(name));

CREATE TABLE connect_conversation_tag (
    conversation_id uuid NOT NULL REFERENCES connect_conversation(id) ON DELETE CASCADE,
    tag_id          uuid NOT NULL REFERENCES connect_tag(id) ON DELETE CASCADE,
    added_by        uuid,
    added_at        timestamptz NOT NULL,
    PRIMARY KEY (conversation_id, tag_id)
);
CREATE INDEX idx_conversation_tag_tag ON connect_conversation_tag (tag_id);

-- Private notes: team only, never sent to the customer; encrypted like kept chat messages.
CREATE TABLE connect_conversation_note (
    id              uuid PRIMARY KEY,
    conversation_id uuid NOT NULL REFERENCES connect_conversation(id) ON DELETE CASCADE,
    org_id          uuid NOT NULL,
    author_user_id  uuid NOT NULL,
    body_enc        text NOT NULL,
    created_at      timestamptz NOT NULL
);
CREATE INDEX idx_note_conversation ON connect_conversation_note (conversation_id, created_at);

-- Who did what to a conversation (assignment history, tags, notes, escalations, SLA breaches). Append-only.
CREATE TABLE connect_conversation_event (
    id              uuid PRIMARY KEY,
    conversation_id uuid NOT NULL REFERENCES connect_conversation(id) ON DELETE CASCADE,
    org_id          uuid NOT NULL,
    actor_user_id   uuid,
    kind            varchar(24) NOT NULL,
    detail          varchar(300),
    created_at      timestamptz NOT NULL
);
CREATE INDEX idx_conv_event_conversation ON connect_conversation_event (conversation_id, created_at);
CREATE INDEX idx_conv_event_org_kind ON connect_conversation_event (org_id, kind, created_at);

CREATE TABLE connect_agent_status (
    org_id     uuid NOT NULL,
    user_id    uuid NOT NULL,
    status     varchar(12) NOT NULL,   -- AVAILABLE | AWAY | OFFLINE
    updated_at timestamptz NOT NULL,
    PRIMARY KEY (org_id, user_id)
);

-- Analytics (G11): handed-over chats by time, any status.
CREATE INDEX idx_conversation_org_handoff_time ON connect_conversation (org_id, handoff_at) WHERE handoff_at IS NOT NULL;
