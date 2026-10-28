-- Outgoing ringback: the caller hears ringback only once a callee device confirms it is ringing.
ALTER TABLE call_session ADD COLUMN alerted_at TIMESTAMPTZ;
-- Live captions/translation: each participant's own consent to have THEIR speech captioned and
-- translated. Off by default; reset per call (a new call_session row).
ALTER TABLE call_session ADD COLUMN caller_captions_consent BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE call_session ADD COLUMN callee_captions_consent BOOLEAN NOT NULL DEFAULT FALSE;
