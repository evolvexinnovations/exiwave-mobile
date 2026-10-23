-- Per-chat restrictions: a VIDEO_CALL channel (refines CALL) so a person can be limited to voice-only
-- or to a video window. Widen the channel columns for the longer enum name.
ALTER TABLE policy_person_rule      ALTER COLUMN channel TYPE VARCHAR(16);
ALTER TABLE policy_schedule_window  ALTER COLUMN channel TYPE VARCHAR(16);
ALTER TABLE policy_override         ALTER COLUMN channel TYPE VARCHAR(16);
