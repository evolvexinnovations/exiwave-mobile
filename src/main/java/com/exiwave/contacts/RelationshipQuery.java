package com.exiwave.contacts;

import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Read-only relationship facts used by the privacy engine, messaging, calls, groups and status. */
public interface RelationshipQuery {
    /** True if {@code owner} has {@code other} in their contacts. */
    boolean isContact(UUID owner, UUID other);

    /** True if {@code blocker} has blocked {@code blocked}. */
    boolean isBlocked(UUID blocker, UUID blocked);

    /** True if either user has blocked the other. */
    boolean isBlockedEitherDirection(UUID a, UUID b);

    /** Subset of {@code candidates} that are contacts of {@code owner}. */
    Set<UUID> contactsAmong(UUID owner, List<UUID> candidates);

    /** Subset of {@code candidates} that have a block in either direction with {@code user}. */
    Set<UUID> blockedEitherDirectionAmong(UUID user, List<UUID> candidates);
}
