-- 12 Dec (owner): Exi Assistant "Clear this prompt" / "Clear chat". Each question and its answer share an
-- exchange id sent by the app, so clearing a prompt (or the whole chat) on the phone also removes exactly
-- those turns from the server-side history - and nothing else. Older turns have no exchange id.
ALTER TABLE assistant_turn ADD COLUMN exchange_id UUID;
CREATE INDEX idx_assistant_turn_exchange ON assistant_turn (user_id, exchange_id) WHERE exchange_id IS NOT NULL;
