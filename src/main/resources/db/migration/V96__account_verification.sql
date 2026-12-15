-- 11 Dec: the blue verified badge. One row per account that is (or was) verified - user_id is the
-- primary key, so an account can never have two verification records. Only AccountVerificationService
-- writes here, and only behind a server-side SUPER_ADMIN check; no user-facing endpoint touches it.
-- Business accounts are app_user rows too (account_type = 'BUSINESS'), so one table covers individuals,
-- businesses and the official system account.
CREATE TABLE account_verification (
    user_id             UUID PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    verification_status VARCHAR(16) NOT NULL CHECK (verification_status IN ('VERIFIED', 'REVOKED')),
    verification_type   VARCHAR(16) NOT NULL CHECK (verification_type IN ('INDIVIDUAL', 'BUSINESS', 'OFFICIAL')),
    verification_reason TEXT        NOT NULL,
    verified_at         TIMESTAMPTZ NOT NULL,
    verified_by         UUID        REFERENCES app_user(id),
    revoked_at          TIMESTAMPTZ,
    revoked_by          UUID        REFERENCES app_user(id),
    revoke_reason       TEXT,
    updated_at          TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_account_verification_status ON account_verification (verification_status);

-- Append-only history (every grant and revoke), shown in the Admin Console. Also mirrored to audit_log.
CREATE TABLE account_verification_event (
    id         UUID PRIMARY KEY,
    user_id    UUID        NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    action     VARCHAR(16) NOT NULL CHECK (action IN ('VERIFIED', 'REVOKED')),
    verification_type VARCHAR(16),
    reason     TEXT        NOT NULL,
    actor_id   UUID        REFERENCES app_user(id),
    created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_account_verification_event_user ON account_verification_event (user_id, created_at DESC);

-- The official "ExiWave" account (V93) is verified from day one (system grant, no admin actor).
INSERT INTO account_verification (user_id, verification_status, verification_type, verification_reason, verified_at, verified_by, updated_at)
VALUES ('00000000-0000-0000-0000-00000000ff1c', 'VERIFIED', 'OFFICIAL', 'Official ExiWave system account', now(), NULL, now())
ON CONFLICT (user_id) DO NOTHING;
INSERT INTO account_verification_event (id, user_id, action, verification_type, reason, actor_id, created_at)
VALUES ('00000000-0000-0000-0000-0000000ff1ce', '00000000-0000-0000-0000-00000000ff1c', 'VERIFIED', 'OFFICIAL',
        'Official ExiWave system account', NULL, now())
ON CONFLICT (id) DO NOTHING;
