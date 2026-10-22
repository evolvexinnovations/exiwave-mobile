-- Per-user choice of who may see their profile photo: EVERYONE | CONTACTS | NOBODY (default EVERYONE).
ALTER TABLE app_user ADD COLUMN photo_visibility varchar(20) NOT NULL DEFAULT 'EVERYONE';
