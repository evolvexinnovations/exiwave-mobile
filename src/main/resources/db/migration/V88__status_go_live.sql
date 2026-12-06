-- 6 Dec (owner): a scheduled status announces itself when it goes live. TRUE only for a status posted for later
-- that hasn't been announced yet; the go-live job clears it (once, even with several servers) and tells the
-- audience's devices (as for a status posted now) and the author ("your scheduled status is now live").
ALTER TABLE status_post ADD COLUMN go_live_pending BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX idx_status_post_go_live ON status_post (created_at) WHERE go_live_pending;
