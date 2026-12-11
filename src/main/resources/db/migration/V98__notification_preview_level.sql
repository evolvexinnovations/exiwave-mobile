-- 11 Dec (owner): "user should configure" what a message notification shows.
-- FULL = name and message (the phone fills in the text), NAME = name only, NONE = just "New message".
-- The server never sees message text; FULL/NAME let it put the chat's name on the push it sends
-- while the app is closed, NONE keeps that push fully generic.
alter table notification_preference add column preview_level varchar(8) not null default 'FULL';
