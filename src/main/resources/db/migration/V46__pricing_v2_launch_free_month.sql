-- Pricing v2 launch (Nov 2026): workflows that were already live before per-workflow pricing get one free month, so no
-- business goes silent on deploy day. They get the largest band for that month (any version they publish fits); from the
-- first renewal they pay their real size band. Each grant is recorded as a ₹0 COMPLIMENTARY payment for the money trail.
-- Runs once; only touches published or paused workflows that have never had a paid month.

CREATE TEMP TABLE pricing_v2_grants ON COMMIT DROP AS
SELECT w.id AS workflow_id, w.org_id, w.business_account_id, w.owner_id, now() AS starts, now() + interval '1 month' AS ends
FROM workflow w
WHERE w.status IN ('PUBLISHED', 'DISABLED') AND w.plan_expires_at IS NULL;

UPDATE workflow w
SET plan_band = 'WF_LARGE', plan_expires_at = g.ends, plan_notified_at = NULL
FROM pricing_v2_grants g
WHERE w.id = g.workflow_id;

INSERT INTO business_plan_payment (id, org_id, business_account_id, plan_interval, amount_paise, currency, provider, status,
                                   period_start, period_end, created_by, note, created_at, paid_at, purpose, workflow_id, band)
SELECT gen_random_uuid(), g.org_id, g.business_account_id, 'MONTHLY', 0, 'INR', 'COMPLIMENTARY', 'PAID', g.starts, g.ends,
       COALESCE(g.owner_id, '00000000-0000-0000-0000-000000000000'), 'Pricing v2 launch: free first month for a workflow that was already live',
       g.starts, g.starts, 'WORKFLOW', g.workflow_id, 'WF_LARGE'
FROM pricing_v2_grants g;
