-- 7 Dec (owner): give +916302533237 complete (unlimited) access to the Exi assistant, same as the
-- other owner number granted in V89. Per-number grants aren't part of the beta draw (V89/V90).
INSERT INTO exi_access_grant (phone_e164, plan, daily_limit, note)
VALUES ('+916302533237', 'UNLIMITED', NULL, 'Owner: complete access (7 Dec)')
ON CONFLICT (phone_e164) DO UPDATE SET plan = EXCLUDED.plan, daily_limit = EXCLUDED.daily_limit, note = EXCLUDED.note;
