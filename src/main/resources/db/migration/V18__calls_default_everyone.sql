-- Default call audience becomes EVERYONE (like messages): anyone on ExiWave can call you unless you
-- restrict it in Privacy. Pre-launch, so existing rows still on the old default are moved too.
ALTER TABLE communication_policy ALTER COLUMN call_base SET DEFAULT 'EVERYONE';
UPDATE communication_policy SET call_base = 'EVERYONE' WHERE call_base = 'CONTACTS_ONLY';
