-- 3 Dec (owner): who may create groups inside a circle. ADMINS = owner and admins (the rule until now, kept as the
-- default so nothing changes for existing circles), MODERATORS = also moderators, MEMBERS = every active member.
ALTER TABLE circle ADD COLUMN group_create_policy VARCHAR(16) NOT NULL DEFAULT 'ADMINS';
ALTER TABLE circle ADD CONSTRAINT circle_group_create_policy_chk CHECK (group_create_policy IN ('ADMINS', 'MODERATORS', 'MEMBERS'));
