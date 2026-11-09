-- Polite endings: when the team asks "anything else, or shall we close this chat?", the time it asked. A chat whose
-- customer doesn't answer within 24 hours is closed with a thank-you.
ALTER TABLE connect_conversation ADD COLUMN end_asked_at TIMESTAMPTZ;
CREATE INDEX idx_conversation_end_asked ON connect_conversation (end_asked_at) WHERE end_asked_at IS NOT NULL AND status = 'HANDOFF';
