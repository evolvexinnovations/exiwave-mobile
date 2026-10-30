package com.exiwave.privacy;

import java.util.UUID;

/**
 * Customer-service reply window: true when {@code senderId} is a business account that {@code recipientId} wrote to
 * recently. Inside the window the business may answer even if the recipient only accepts messages from contacts —
 * the recipient started the conversation. Blocks, per-person denials, closed overrides, schedules and the
 * NOBODY / selected-people base policies still apply (the reply is evaluated as if the business were a contact).
 */
public interface ReplyWindow {
    boolean isOpen(UUID senderId, UUID recipientId);
}
