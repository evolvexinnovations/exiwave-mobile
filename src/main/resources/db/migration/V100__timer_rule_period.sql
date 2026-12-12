-- 12 Dec (owner): Timer Rules become a single period - a start and an end date/time - during which one-to-one
-- messages (or calls) to this user are held off. The rule is active only between the two instants and simply stops
-- applying at the end: no job flips it off, so it expires on time even with every app closed, the same on all
-- devices and in every timezone. Groups are never affected.
ALTER TABLE communication_policy
    ADD COLUMN call_timer_start    TIMESTAMPTZ,
    ADD COLUMN call_timer_end      TIMESTAMPTZ,
    ADD COLUMN message_timer_start TIMESTAMPTZ,
    ADD COLUMN message_timer_end   TIMESTAMPTZ,
    ADD CONSTRAINT chk_call_timer_period    CHECK (call_timer_start IS NULL OR (call_timer_end IS NOT NULL AND call_timer_end > call_timer_start)),
    ADD CONSTRAINT chk_message_timer_period CHECK (message_timer_start IS NULL OR (message_timer_end IS NOT NULL AND message_timer_end > message_timer_start));

-- The old Timer Rules were a weekly "accept only between HH:MM and HH:MM" schedule with no end date: they never
-- expired, read the opposite way round to what people set ("10:30-22:00" kept messages OUT the rest of the day),
-- and that refusal also starved group members of each other's keys. The app no longer offers it; switch it off so
-- nobody stays restricted by a rule they can't see. (The window rows are kept; nothing else changes.)
UPDATE communication_policy
   SET call_schedule_enabled = FALSE, message_schedule_enabled = FALSE, version = version + 1, updated_at = now()
 WHERE call_schedule_enabled OR message_schedule_enabled;
