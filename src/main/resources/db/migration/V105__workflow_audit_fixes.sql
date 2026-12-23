-- 23 Dec (workflow audit fixes)
-- F1/F2: a live chat pauses before an outside call (Call API, order lookup/update, email, SMS) so the call runs with no
-- database transaction or lock held. calling_at marks a chat whose call is in progress; a call older than 2 minutes
-- (the server stopped mid-call) is closed with an apology instead of being repeated.
ALTER TABLE connect_conversation ADD COLUMN calling_at TIMESTAMPTZ;
CREATE INDEX idx_conversation_calling ON connect_conversation (calling_at) WHERE calling_at IS NOT NULL;

-- F8: shorter path to live. Platform settings for Connect (super admins change them in Admin → Pricing).
-- workflow_trial_days: an organization's first workflow may go live free for this many days (0 = no trial).
CREATE TABLE connect_setting (
    key         VARCHAR(48)  PRIMARY KEY,
    value       VARCHAR(200) NOT NULL,
    updated_by  UUID,
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
INSERT INTO connect_setting (key, value) VALUES ('workflow_trial_days', '0');
