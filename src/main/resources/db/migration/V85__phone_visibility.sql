-- EXI-SIP Privacy Guard (4 Dec 2026): who can see my phone number on my profile.
-- EVERYONE keeps today's behaviour for every existing account; CONTACTS = people I saved; NOBODY.
ALTER TABLE app_user ADD COLUMN phone_visibility varchar(20) NOT NULL DEFAULT 'EVERYONE';
ALTER TABLE app_user ADD CONSTRAINT app_user_phone_visibility_chk CHECK (phone_visibility IN ('EVERYONE', 'CONTACTS', 'NOBODY'));
