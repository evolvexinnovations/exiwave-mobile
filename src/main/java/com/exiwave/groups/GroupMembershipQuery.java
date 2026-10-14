package com.exiwave.groups;

import java.util.List;
import java.util.UUID;

/** Read-only membership facts for messaging, calls and transfer. */
public interface GroupMembershipQuery {
    boolean isMember(UUID groupId, UUID userId);
    /** Active member ids of a group (bounded by the group size limit). */
    List<UUID> memberIds(UUID groupId);
    /** True if {@code userId} may post to the group (member, and admin if the group restricts posting). */
    boolean canPost(UUID groupId, UUID userId);
}
