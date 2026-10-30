-- Which of the recipient's devices have fetched a direct-message attachment. The relay copy is deleted
-- only once EVERY active device of the recipient has it (a phone completing no longer pulls the file
-- out from under a linked web device that hasn't downloaded it yet). Expiry still removes everything.
CREATE TABLE transfer_download (
    transfer_id   UUID        NOT NULL REFERENCES transfer_session (id) ON DELETE CASCADE,
    device_id     UUID        NOT NULL,
    downloaded_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (transfer_id, device_id)
);
