-- 3 Dec (owner): schedule a chat message for later. The sender's phone encrypts it when it is scheduled (exactly
-- like a normal send, one copy per device); the server keeps that request unread and replays it at send_at.
-- If a recipient (or group member) has a device the message wasn't encrypted for by then, it is NOT sent:
-- status NEEDS_PHONE, and the sender's phone re-encrypts and sends it when it next opens ExiWave.
CREATE TABLE scheduled_message (
    id                UUID PRIMARY KEY,
    sender_id         UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    sender_device_id  UUID NOT NULL,
    kind              VARCHAR(8) NOT NULL CHECK (kind IN ('DIRECT', 'GROUP')),
    target_id         UUID NOT NULL,
    client_message_id VARCHAR(64) NOT NULL,
    request_json      TEXT NOT NULL,
    -- {deviceId: keyVersion} of the recipients' devices when it was scheduled: a device that changes its keys
    -- before send_at can't read the stored copy either, so that also means NEEDS_PHONE.
    key_snapshot      TEXT NOT NULL DEFAULT '{}',
    send_at           TIMESTAMPTZ NOT NULL,
    status            VARCHAR(12) NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'SENDING', 'SENT', 'CANCELLED', 'FAILED', 'NEEDS_PHONE')),
    failure_reason    VARCHAR(300),
    envelope_id       UUID,
    created_at        TIMESTAMPTZ NOT NULL,
    updated_at        TIMESTAMPTZ NOT NULL,
    sent_at           TIMESTAMPTZ,
    UNIQUE (sender_id, client_message_id)
);
CREATE INDEX scheduled_message_due ON scheduled_message (send_at) WHERE status = 'SCHEDULED';
CREATE INDEX scheduled_message_sender ON scheduled_message (sender_id, send_at);
