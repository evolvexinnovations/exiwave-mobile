-- 30 Dec (owner): Exi for "6302533237, 6281597586, 9392373284" (complete access) besides the random beta draw.
-- Per-number grants aren't part of the draw (V89/V90). Earlier grants for other numbers are left as they are.
INSERT INTO exi_access_grant (phone_e164, plan, daily_limit, note) VALUES
    ('+916302533237', 'UNLIMITED', NULL, 'Owner: complete access (30 Dec)'),
    ('+916281597586', 'UNLIMITED', NULL, 'Owner: complete access (30 Dec)'),
    ('+919392373284', 'UNLIMITED', NULL, 'Owner: complete access (30 Dec)')
ON CONFLICT (phone_e164) DO UPDATE SET plan = EXCLUDED.plan, daily_limit = EXCLUDED.daily_limit, note = EXCLUDED.note;


-- 30 Dec (owner: "only for the random 1 in 200, not for all"): make sure the beta draw is on. The odds stay as they
-- are (1 in 200), and nobody's earlier draw changes.
UPDATE exi_access_settings SET beta_enabled = TRUE, updated_at = now() WHERE id = 1 AND beta_enabled = FALSE;
