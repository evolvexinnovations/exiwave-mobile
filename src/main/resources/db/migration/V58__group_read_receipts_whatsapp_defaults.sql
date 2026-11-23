-- Tester round 23 Nov 2026 (row 81): group Message info should move a member from "Delivered to" to
-- "Read by" once they read the message, like WhatsApp. New groups now start with read receipts tracked,
-- shown and timed (GroupSettingsDefaults). Groups whose settings were never changed by an admin
-- (settings_updated_at IS NULL) follow the new defaults; groups an admin configured keep their choice.
-- A member's personal "read receipts off" still hides them as a reader.
ALTER TABLE group_chat ALTER COLUMN show_read_receipts SET DEFAULT TRUE;
ALTER TABLE group_chat ALTER COLUMN track_read_receipts SET DEFAULT TRUE;
ALTER TABLE group_chat ALTER COLUMN show_read_timestamps SET DEFAULT TRUE;

UPDATE group_chat
   SET show_read_receipts = TRUE,
       track_read_receipts = TRUE,
       show_read_timestamps = TRUE
 WHERE settings_updated_at IS NULL;
