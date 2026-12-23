-- 22 Dec (owner, decision 3 = B): a recovery email for two-step verification, like WhatsApp.
-- two_step_email is set only after the person typed the code we emailed to it; two_step_email_pending holds an
-- address that is waiting for its code.
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS two_step_email VARCHAR(254);
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS two_step_email_pending VARCHAR(254);
