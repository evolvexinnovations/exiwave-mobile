-- When a chat was handed to the business's team, and whether the team was reminded (one reminder after 15 minutes with
-- no reply). Used to push "Customer waiting" to the team's phones.
ALTER TABLE connect_conversation ADD COLUMN handoff_at timestamptz;
ALTER TABLE connect_conversation ADD COLUMN handoff_reminded_at timestamptz;
CREATE INDEX idx_conversation_handoff_waiting ON connect_conversation (handoff_at) WHERE status = 'HANDOFF' AND handoff_reminded_at IS NULL;
