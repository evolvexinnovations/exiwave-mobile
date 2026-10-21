-- Full registration profile (spec §5): structured name, age and location.
-- All nullable so existing OTP-only and earlier password accounts keep working unchanged;
-- display_name stays the single public name (derived from first + last at registration).

ALTER TABLE app_user
    ADD COLUMN first_name        VARCHAR(80),
    ADD COLUMN last_name         VARCHAR(80),
    ADD COLUMN age               INTEGER,
    ADD COLUMN country           VARCHAR(100),
    ADD COLUMN state_region      VARCHAR(120),
    ADD COLUMN city              VARCHAR(120),
    ADD COLUMN marketing_opt_in  BOOLEAN NOT NULL DEFAULT FALSE;

-- Guard impossible ages at the database layer in addition to request validation.
ALTER TABLE app_user
    ADD CONSTRAINT ck_app_user_age CHECK (age IS NULL OR (age >= 13 AND age <= 120));
