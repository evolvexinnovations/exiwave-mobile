-- WhatsApp-Web-style device linking: a web client starts a pending link; the authenticated primary
-- device (phone) approves it; the web client then claims the issued session with a secret it holds.
CREATE TABLE device_link (
    id                   uuid PRIMARY KEY,
    code                 varchar(16) NOT NULL,          -- short human code (fallback to the QR)
    pairing_nonce_hash   varchar(64) NOT NULL,          -- sha256 of the nonce embedded in the QR
    claim_token_hash     varchar(64) NOT NULL,          -- sha256 of the secret the web keeps to claim
    status               varchar(16) NOT NULL,          -- PENDING | APPROVED | CLAIMED | EXPIRED | DENIED
    approved_user_id     uuid,
    approved_device_id   uuid,
    session_id           uuid,
    issued_refresh_token varchar(128),                  -- handed to the web once, then cleared on claim
    issued_access_token  text,
    access_expires_at    timestamptz,
    created_at           timestamptz NOT NULL,
    approved_at          timestamptz,
    expires_at           timestamptz NOT NULL
);
CREATE INDEX idx_device_link_code ON device_link (code);
CREATE INDEX idx_device_link_expires ON device_link (expires_at);
