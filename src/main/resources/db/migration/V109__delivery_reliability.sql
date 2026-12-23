-- 23 Dec 2026 (owner: "audit message delivery reliability using Kafka and implement everything that is missing").
--
-- 1. Per-conversation sequence numbers. Every chat envelope gets the conversation it belongs to and a number that
--    goes up by exactly one per message in that conversation, so a device can see that something is missing and
--    ask for it again (GET /messages/resync). The number is taken in the SAME transaction as the insert, from a
--    row that is locked until commit: a send that rolls back gives its number back (no gaps), and two sends to
--    one conversation are numbered in commit order. Server-made envelopes (receipts, read sync, group events:
--    client_message_id 'sys:...', and the official account's 'official.*') are not chat messages and get none.
CREATE TABLE conversation_sequence (
    conversation_key VARCHAR(80) PRIMARY KEY,
    last_seq         BIGINT      NOT NULL
);

ALTER TABLE message_envelope ADD COLUMN conversation_key VARCHAR(80);
ALTER TABLE message_envelope ADD COLUMN conv_seq BIGINT;
CREATE INDEX idx_envelope_conversation_seq ON message_envelope (conversation_key, conv_seq) WHERE conv_seq IS NOT NULL;

CREATE OR REPLACE FUNCTION message_envelope_conv_seq() RETURNS trigger AS $$
DECLARE
    k VARCHAR(80);
BEGIN
    IF NEW.client_message_id LIKE 'sys:%' OR NEW.content_type LIKE 'official.%' THEN
        RETURN NEW;
    END IF;
    IF NEW.conversation_type = 'GROUP' AND NEW.group_id IS NOT NULL THEN
        k := 'g:' || NEW.group_id;
    ELSIF NEW.recipient_user_id IS NOT NULL THEN
        -- Same key for both people: the two ids in byte order (the database's own key; the app uses it as given).
        IF NEW.sender_id <= NEW.recipient_user_id THEN
            k := 'd:' || NEW.sender_id || ':' || NEW.recipient_user_id;
        ELSE
            k := 'd:' || NEW.recipient_user_id || ':' || NEW.sender_id;
        END IF;
    ELSE
        RETURN NEW;
    END IF;
    INSERT INTO conversation_sequence (conversation_key, last_seq) VALUES (k, 1)
        ON CONFLICT (conversation_key) DO UPDATE SET last_seq = conversation_sequence.last_seq + 1
        RETURNING last_seq INTO NEW.conv_seq;
    NEW.conversation_key := k;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_message_envelope_conv_seq BEFORE INSERT ON message_envelope
    FOR EACH ROW EXECUTE FUNCTION message_envelope_conv_seq();

-- 2. Transactional outbox: the Kafka event is written in the same transaction as the message, and a relay
--    publishes it afterwards. Nothing is ever dropped: a row stays PENDING (with backoff) until Kafka accepts it.
CREATE TABLE message_outbox (
    id              UUID PRIMARY KEY,
    event_id        UUID         NOT NULL,                 -- the event's own id (consumers dedupe on it)
    event_type      VARCHAR(32)  NOT NULL,                 -- message.created | push.requested
    topic           VARCHAR(128) NOT NULL,
    msg_key         VARCHAR(128) NOT NULL,                 -- Kafka key = conversation key (ordering per conversation)
    payload         TEXT         NOT NULL,
    state           VARCHAR(12)  NOT NULL,                 -- PENDING | PUBLISHED
    attempts        INT          NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ  NOT NULL,
    last_error      VARCHAR(500),
    created_at      TIMESTAMPTZ  NOT NULL,
    published_at    TIMESTAMPTZ,
    UNIQUE (event_id)
);
CREATE INDEX idx_message_outbox_pending ON message_outbox (created_at) WHERE state = 'PENDING';
CREATE INDEX idx_message_outbox_pending_key ON message_outbox (msg_key, next_attempt_at) WHERE state = 'PENDING';
CREATE INDEX idx_message_outbox_published ON message_outbox (published_at) WHERE state = 'PUBLISHED';

-- 3. Idempotent consumers: one row per (consumer group, event) handled. Written in the same transaction as the
--    consumer's own database work, so a redelivered or duplicate event is recognised and skipped.
CREATE TABLE kafka_processed_event (
    consumer_group VARCHAR(64) NOT NULL,
    event_id       UUID        NOT NULL,
    processed_at   TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (consumer_group, event_id)
);
CREATE INDEX idx_kafka_processed_at ON kafka_processed_event (processed_at);

-- 4. Last resort for events that failed every retry AND could not be written to the dead-letter topic either:
--    kept here instead of being lost. Admins can see and replay them.
CREATE TABLE kafka_dead_letter (
    id             UUID PRIMARY KEY,
    topic          VARCHAR(128) NOT NULL,
    msg_key        VARCHAR(128),
    payload        TEXT         NOT NULL,
    consumer_group VARCHAR(64),
    error          VARCHAR(1000),
    created_at     TIMESTAMPTZ  NOT NULL,
    replayed_at    TIMESTAMPTZ
);
CREATE INDEX idx_kafka_dead_letter_created ON kafka_dead_letter (created_at);
