-- 5 Dec (owner): deleting calls from your own call log (one, several, or all). Only YOUR log changes; the other
-- person's log and the call record itself stay. Works for 1:1 calls (call_session) and group calls (group_call).
CREATE TABLE call_log_hidden (
    user_id   UUID        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    call_id   UUID        NOT NULL,
    hidden_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, call_id)
);
