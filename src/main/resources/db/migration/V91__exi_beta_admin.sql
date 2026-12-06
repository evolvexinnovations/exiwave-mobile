-- 6 Dec (owner): super admins see everyone who has Exi from the beta draw and can take it away (or give it).
-- An admin's decision is kept: changing the odds never re-draws someone an admin removed.
ALTER TABLE exi_beta_seat ADD COLUMN set_by_admin BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE exi_beta_seat ADD COLUMN changed_at TIMESTAMPTZ;
ALTER TABLE exi_beta_seat ADD COLUMN changed_by UUID;
CREATE INDEX idx_exi_beta_seat_won ON exi_beta_seat (won, joined_at DESC);
