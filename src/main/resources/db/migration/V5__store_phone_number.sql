-- WhatsApp-style identity: store the E.164 number so the app can show a number for people the
-- viewer hasn't named yet. The hash (phone_hash) stays the identity key. RDS is encrypted at rest.
-- Nullable; existing accounts backfill their number on next sign-in.

ALTER TABLE app_user
    ADD COLUMN phone_e164 VARCHAR(24);
