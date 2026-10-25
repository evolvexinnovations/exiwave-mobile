-- Status media: a status may reference one relay transfer that carries its (client-encrypted) photo or
-- video. The transfer is created with purpose STATUS (no recipient/group), then pinned to the status on
-- POST /status: its expiry is aligned with the status' 24 h expiry and its download authorisation is the
-- status audience. The existing transfer retention job frees the blob once that expiry passes; an early
-- delete of the status frees it immediately.
ALTER TABLE transfer_session ADD COLUMN purpose   VARCHAR(12) NOT NULL DEFAULT 'CHAT';   -- CHAT | STATUS
ALTER TABLE transfer_session ADD COLUMN status_id UUID;
CREATE INDEX idx_transfer_status ON transfer_session (status_id) WHERE status_id IS NOT NULL;

ALTER TABLE status_post ADD COLUMN media_transfer_id UUID;
