-- 28 Dec 2026 (owner: "push notifications are not working properly for messages or any kind of activities" - mobile).
-- Expo accepting a push (a "ticket") is not delivery: whether FCM/APNs took it is only in the push RECEIPT, which the
-- server never asked for, so a broken credential, an unregistered phone or a too-big payload failed silently.
-- The receipt is now fetched for every sent push and kept with the row (also shown in GET /notifications/push-log).
ALTER TABLE push_outbox ADD COLUMN receipt_status VARCHAR(16);
ALTER TABLE push_outbox ADD COLUMN receipt_error  VARCHAR(255);
ALTER TABLE push_outbox ADD COLUMN receipt_checked_at TIMESTAMPTZ;
CREATE INDEX idx_push_outbox_receipt_due ON push_outbox (sent_at) WHERE state = 'SENT' AND receipt_checked_at IS NULL AND provider_ticket IS NOT NULL;
