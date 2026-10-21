-- Per-person time windows (spec §16/§17): an ALLOW rule may restrict a person to a time-of-day
-- window in the user's timezone ("only let X message me between 18:00 and 21:00"). Both nullable;
-- a rule with neither set behaves exactly as before.

ALTER TABLE policy_person_rule
    ADD COLUMN window_start TIME,
    ADD COLUMN window_end   TIME;
