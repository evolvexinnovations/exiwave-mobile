-- Pricing v2 (4 Nov 2026): the category tick is a subscription (₹499/month, yearly price set by ExiWave) and every live
-- workflow has its own monthly price by size band. Additive only.

-- Prices ExiWave admins can change without a release. Bands: a workflow's "units" (steps; steps that reach the business's
-- own systems count 3) pick the first band whose max_units it fits; the last band has no maximum.
CREATE TABLE connect_price (
    code         VARCHAR(24)  PRIMARY KEY,       -- TICK_MONTHLY | TICK_YEARLY | WF_SMALL | WF_MEDIUM | WF_LARGE
    label        VARCHAR(60)  NOT NULL,
    max_units    INTEGER,                        -- workflow bands only; NULL = no upper limit
    amount_paise BIGINT       NOT NULL CHECK (amount_paise >= 0),
    sort_order   INTEGER      NOT NULL,
    updated_by   UUID,
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    version      BIGINT       NOT NULL DEFAULT 0
);
-- Starting values; change them in Admin → Pricing. (Tick rows are created at start-up from exiwave.connect.trust.* if missing.)
INSERT INTO connect_price (code, label, max_units, amount_paise, sort_order) VALUES
    ('WF_SMALL',  'Small workflow',  10,   19900, 10),
    ('WF_MEDIUM', 'Medium workflow', 30,   49900, 20),
    ('WF_LARGE',  'Large workflow',  NULL, 99900, 30);

-- A workflow's own paid period and the band it was paid for.
ALTER TABLE workflow ADD COLUMN plan_band        VARCHAR(24);
ALTER TABLE workflow ADD COLUMN plan_expires_at  TIMESTAMPTZ;
ALTER TABLE workflow ADD COLUMN plan_notified_at TIMESTAMPTZ;
CREATE INDEX idx_workflow_plan_expiry ON workflow (plan_expires_at) WHERE plan_expires_at IS NOT NULL;

-- Payments now cover the tick (TICK), a workflow month (WORKFLOW) and a workflow moving to a bigger band (WORKFLOW_UPGRADE).
ALTER TABLE business_plan_payment ADD COLUMN purpose     VARCHAR(20) NOT NULL DEFAULT 'TICK';
ALTER TABLE business_plan_payment ADD COLUMN workflow_id UUID REFERENCES workflow (id) ON DELETE SET NULL;
ALTER TABLE business_plan_payment ADD COLUMN band        VARCHAR(24);
ALTER TABLE business_plan_payment ALTER COLUMN business_account_id DROP NOT NULL;
CREATE INDEX idx_bpp_workflow ON business_plan_payment (workflow_id, created_at DESC) WHERE workflow_id IS NOT NULL;
CREATE INDEX idx_bpp_org ON business_plan_payment (org_id, created_at DESC);

-- Reminders during the grace period after a plan ends.
CREATE INDEX idx_business_plan_expiry ON business_account (plan_expires_at) WHERE plan_expires_at IS NOT NULL;
