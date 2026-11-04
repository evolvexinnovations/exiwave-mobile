-- Pricing v2 launch (Nov 2026): workflows that were already live before per-workflow pricing have never had a paid month.
-- Nothing is given for free: their (non-existent) paid period is treated as ending at deploy time, so the normal grace
-- period applies — they keep answering for exiwave.connect.trust.grace-days (3) while owners are reminded to pay, then they
-- stop until paid. Paying starts the month from this moment (grace days are not extra time). No payment rows are written.
-- Only touches published or paused workflows that have never had a paid month; running it again changes nothing.
UPDATE workflow
SET plan_expires_at = now(), plan_band = NULL, plan_notified_at = NULL
WHERE status IN ('PUBLISHED', 'DISABLED') AND plan_expires_at IS NULL;
