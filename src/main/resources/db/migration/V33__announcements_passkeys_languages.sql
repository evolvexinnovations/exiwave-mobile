-- WhatsApp parity, rounds 6–7: community announcement groups, passkeys, profile languages.

-- Profile languages: up to 5 lower-case codes, comma-separated ("en,te"). Shown under the name, like the display name.
ALTER TABLE app_user ADD COLUMN languages varchar(32) NOT NULL DEFAULT '';

-- Community announcement group: an ordinary group (only admins post) whose membership mirrors the community.
ALTER TABLE circle ADD COLUMN announcement_group_id UUID;
ALTER TABLE group_chat ADD COLUMN community_id UUID;
CREATE INDEX group_chat_community ON group_chat (community_id) WHERE community_id IS NOT NULL;

-- Passkeys (WebAuthn). The public key and its metadata are stored as the authenticator's
-- attested-credential-data bytes; nothing secret is kept server-side.
CREATE TABLE passkey_credential (
    id                    UUID         PRIMARY KEY,
    user_id               UUID         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    credential_id         varchar(1400) NOT NULL,          -- base64url of the raw credential id
    attested_credential   bytea        NOT NULL,
    sign_count            bigint       NOT NULL DEFAULT 0,
    uv_initialized        boolean      NOT NULL DEFAULT false,
    backup_eligible       boolean      NOT NULL DEFAULT false,
    backup_state          boolean      NOT NULL DEFAULT false,
    transports            varchar(120) NOT NULL DEFAULT '',
    name                  varchar(64)  NOT NULL,
    created_at            TIMESTAMPTZ  NOT NULL,
    last_used_at          TIMESTAMPTZ
);
CREATE UNIQUE INDEX passkey_credential_cred_unique ON passkey_credential (credential_id);
CREATE INDEX passkey_credential_user ON passkey_credential (user_id);

-- Short-lived, single-use WebAuthn challenges (registration while signed in, or sign-in).
CREATE TABLE passkey_challenge (
    id          UUID        PRIMARY KEY,
    purpose     varchar(12) NOT NULL,          -- REGISTER | LOGIN
    user_id     UUID,                          -- REGISTER: the signed-in user; LOGIN: set when a number was given
    challenge   bytea       NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    used_at     TIMESTAMPTZ
);
CREATE INDEX passkey_challenge_expires ON passkey_challenge (expires_at);
