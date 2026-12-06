-- 6 Dec (owner): Exi assistant beta. Who may use Exi and how many prompts a day (reset at midnight, India time).
-- Every Exi request counts — questions, music, YouTube, alarms, reminders, to-dos, pictures.

-- Per phone number (applies as soon as that number signs in; no account id needed in advance).
CREATE TABLE exi_access_grant (
    phone_e164  VARCHAR(24) PRIMARY KEY,
    plan        VARCHAR(16) NOT NULL CHECK (plan IN ('UNLIMITED', 'LIMITED', 'BLOCKED')),
    daily_limit INT CHECK (daily_limit IS NULL OR daily_limit BETWEEN 1 AND 10000),
    note        VARCHAR(200),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by  UUID,
    CHECK (plan <> 'LIMITED' OR daily_limit IS NOT NULL)
);

-- Beta places: the first people to use Exi get one, up to the cap below. Kept, so they don't lose Exi later.
CREATE TABLE exi_beta_seat (
    user_id   UUID PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row of beta settings (admins change it from the console API).
CREATE TABLE exi_access_settings (
    id               SMALLINT PRIMARY KEY CHECK (id = 1),
    beta_enabled     BOOLEAN NOT NULL,
    beta_seats       INT NOT NULL CHECK (beta_seats >= 0),
    beta_daily_limit INT NOT NULL CHECK (beta_daily_limit BETWEEN 1 AND 10000),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by       UUID
);

INSERT INTO exi_access_settings (id, beta_enabled, beta_seats, beta_daily_limit) VALUES (1, TRUE, 200, 10);

INSERT INTO exi_access_grant (phone_e164, plan, daily_limit, note) VALUES
    ('+916281197586', 'UNLIMITED', NULL, 'Owner: complete access (6 Dec)'),
    ('+919392373284', 'LIMITED', 10, 'Owner: 10 prompts a day (6 Dec)');
