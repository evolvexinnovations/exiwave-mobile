package com.exiwave.presence;

/**
 * Deterministic visibility rules for a person's presence (pure, unit-tested). Group membership is NOT
 * an input: being in the same group never reveals anything (Rule 4 of the spec).
 */
public final class PresenceRules {
    private PresenceRules() {}

    /**
     * @param self       the viewer is the person themself
     * @param blocked    a block exists in either direction
     * @param isContact  the person has the viewer saved as a contact
     * @param excluded   the viewer is on the person's "contacts except" list
     */
    public static boolean canSeeLastSeen(PresencePrivacy.LastSeen rule, boolean self, boolean blocked, boolean isContact, boolean excluded) {
        if (self) return true;
        if (blocked) return false;
        return switch (rule) {
            case EVERYONE -> true;
            case CONTACTS -> isContact;
            case CONTACTS_EXCEPT -> isContact && !excluded;
            case NOBODY -> false;
        };
    }

    public static boolean canSeeOnline(PresencePrivacy.Online rule, boolean lastSeenVisible, boolean self, boolean blocked) {
        if (self) return true;
        if (blocked) return false;
        return rule == PresencePrivacy.Online.EVERYONE || lastSeenVisible;
    }
}
