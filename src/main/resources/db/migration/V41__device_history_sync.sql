-- Chat history handed from the phone to a newly linked device (ExiWave Web), WhatsApp-style.
-- The phone encrypts the history with a fresh key (secretbox) and seals that key to the new device's public keys,
-- so the server only stores opaque bytes it cannot read. Deleted once imported, or after 24 hours. Additive only.
CREATE TABLE history_sync (
    id              UUID         PRIMARY KEY,
    user_id         UUID         NOT NULL REFERENCES app_user (id),
    from_device_id  UUID         NOT NULL,
    to_device_id    UUID         NOT NULL,
    sealed_key      TEXT         NOT NULL,          -- the bundle key, sealed (X3DH) to the target device only
    total_chunks    INT          NOT NULL,
    total_bytes     BIGINT       NOT NULL,
    state           VARCHAR(16)  NOT NULL,          -- UPLOADING | READY
    created_at      TIMESTAMPTZ  NOT NULL,
    expires_at      TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_history_sync_target ON history_sync (to_device_id, state);
CREATE INDEX idx_history_sync_expiry ON history_sync (expires_at);

CREATE TABLE history_sync_chunk (
    sync_id         UUID         NOT NULL REFERENCES history_sync (id) ON DELETE CASCADE,
    idx             INT          NOT NULL,
    data            BYTEA        NOT NULL,
    PRIMARY KEY (sync_id, idx)
);
