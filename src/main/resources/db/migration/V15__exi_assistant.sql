-- Exi assistant: alarms + recurrence on reminders, important dates, server-side conversation history.

ALTER TABLE reminder ADD COLUMN kind              VARCHAR(12) NOT NULL DEFAULT 'REMINDER';   -- REMINDER | ALARM
ALTER TABLE reminder ADD COLUMN recurrence        VARCHAR(12) NOT NULL DEFAULT 'NONE';       -- NONE | DAILY | WEEKLY | MONTHLY | YEARLY | WEEKDAYS
ALTER TABLE reminder ADD COLUMN important_date_id UUID;
CREATE INDEX idx_reminder_important_date ON reminder (important_date_id) WHERE important_date_id IS NOT NULL;

-- Birthdays / anniversaries: calendar dates (no timezone), backed by yearly reminders at 09:00 user-local.
CREATE TABLE important_date (
    id                 UUID PRIMARY KEY,
    user_id            UUID         NOT NULL REFERENCES app_user (id),
    label              VARCHAR(120) NOT NULL,
    relation           VARCHAR(60),
    month              INTEGER      NOT NULL,
    day                INTEGER      NOT NULL,
    year               INTEGER,
    remind_days_before VARCHAR(64)  NOT NULL DEFAULT '0',                  -- csv of day offsets, 0 = on the day
    timezone           VARCHAR(64)  NOT NULL,
    created_at         TIMESTAMPTZ  NOT NULL,
    updated_at         TIMESTAMPTZ  NOT NULL,
    CHECK (month BETWEEN 1 AND 12),
    CHECK (day BETWEEN 1 AND 31)
);
CREATE INDEX idx_important_date_user ON important_date (user_id, month, day);

-- Exi conversation history (only while the user's Memory setting is on; last 200 turns / 90 days).
CREATE TABLE assistant_turn (
    id         UUID PRIMARY KEY,
    user_id    UUID          NOT NULL REFERENCES app_user (id),
    role       VARCHAR(16)   NOT NULL,                                    -- user | assistant
    content    VARCHAR(2000) NOT NULL,
    created_at TIMESTAMPTZ   NOT NULL
);
CREATE INDEX idx_assistant_turn_user_time ON assistant_turn (user_id, created_at);
CREATE INDEX idx_assistant_turn_fts ON assistant_turn USING GIN (to_tsvector('simple', content));
