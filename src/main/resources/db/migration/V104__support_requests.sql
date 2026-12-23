-- 23 Dec (owner): Settings → Help & support → "Get help or report a problem" about a chat, group, circle or channel.
-- Read and answered by ExiWave staff in the Admin Console (Help & reports); the answer reaches the person as a chat
-- message from ExiWave. A report also files an abuse_report so the existing report counts keep working.
CREATE TABLE support_request (
    id            UUID PRIMARY KEY,
    user_id       UUID          NOT NULL REFERENCES app_user (id),
    kind          VARCHAR(8)    NOT NULL,                  -- REPORT | HELP
    about         VARCHAR(8)    NOT NULL,                  -- CHAT | GROUP | CIRCLE | CHANNEL | OTHER
    target_id     UUID,                                    -- the other person (CHAT), group, circle or channel
    target_name   VARCHAR(120)  NOT NULL DEFAULT '',       -- what the person saw when they picked it
    category      VARCHAR(24),                             -- reports: SPAM | HARASSMENT | ILLEGAL | OTHER
    message       VARCHAR(1000) NOT NULL DEFAULT '',
    state         VARCHAR(10)   NOT NULL DEFAULT 'OPEN',   -- OPEN | ANSWERED | CLOSED
    reply         VARCHAR(1000),
    handled_by    UUID,
    handled_at    TIMESTAMPTZ,
    abuse_report_id UUID,
    created_at    TIMESTAMPTZ   NOT NULL
);
CREATE INDEX idx_support_request_state ON support_request (state, created_at DESC);
CREATE INDEX idx_support_request_user ON support_request (user_id, created_at DESC);

-- circle (community) reports
ALTER TABLE abuse_report ADD COLUMN community_id UUID;
