-- 23 Dec (tester rows 1–2: Circles ⋮ → My Invitations with pending, accepted and declined).
-- Who added / invited someone to a circle and when they answered. Declined invitations are kept (state DECLINED)
-- instead of deleted, so they show under "Declined"; they can be invited again.
ALTER TABLE circle_member ADD COLUMN invited_by UUID;
ALTER TABLE circle_member ADD COLUMN invited_at TIMESTAMPTZ;
ALTER TABLE circle_member ADD COLUMN decided_at TIMESTAMPTZ;
CREATE INDEX idx_circle_member_invited ON circle_member (user_id, state) WHERE invited_by IS NOT NULL;
