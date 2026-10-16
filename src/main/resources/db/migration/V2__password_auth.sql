-- Password-based accounts alongside phone + OTP.
-- Email/password become the primary credential; phone + OTP stays as a backup login path.
-- Columns are nullable so existing OTP-only accounts keep working unchanged.

ALTER TABLE app_user
    ADD COLUMN email         VARCHAR(255),
    ADD COLUMN password_hash VARCHAR(100),
    ADD COLUMN address       VARCHAR(300) NOT NULL DEFAULT '';

-- Case-insensitive uniqueness on email, only for rows that have one.
CREATE UNIQUE INDEX uq_app_user_email ON app_user (lower(email)) WHERE email IS NOT NULL;
