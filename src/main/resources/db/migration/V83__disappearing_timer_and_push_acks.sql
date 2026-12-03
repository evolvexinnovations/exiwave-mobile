-- TC-258 (30 Nov 2026): disappearing messages decided by the server.
-- One row per conversation ("d:<smaller user id>:<larger user id>" or "g:<group id>"): the timer that applies to
-- messages accepted from now on. Each message gets its own disappear_at from the server's clock when accepted, so
-- messages sent just before / after a change are handled the same way on every device.
CREATE TABLE conversation_timer (
    conv_key    VARCHAR(80) PRIMARY KEY,
    ttl_seconds INTEGER     NOT NULL CHECK (ttl_seconds >= 0),
    changed_by  UUID        NOT NULL,
    changed_at  TIMESTAMPTZ NOT NULL
);

-- When a message disappears (server time). The server's relay copy also expires then (expires_at = least of both),
-- so an expired message is never handed out by sync again.
ALTER TABLE message_envelope ADD COLUMN disappear_at TIMESTAMPTZ;
