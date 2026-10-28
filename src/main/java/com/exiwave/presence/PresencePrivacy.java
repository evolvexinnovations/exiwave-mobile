package com.exiwave.presence;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A user's personal presence privacy. Separate from group settings; group admins can never override it. */
@Entity
@Table(name = "presence_privacy")
public class PresencePrivacy {
    public enum LastSeen { EVERYONE, CONTACTS, CONTACTS_EXCEPT, NOBODY }
    public enum Online { EVERYONE, SAME_AS_LAST_SEEN }

    @Id @Column(name = "user_id")
    private UUID userId;
    @Column(name = "typing_enabled", nullable = false)
    private boolean typingEnabled = true;
    @Enumerated(EnumType.STRING) @Column(name = "last_seen_visibility", nullable = false, length = 16)
    private LastSeen lastSeen = LastSeen.CONTACTS;
    @Enumerated(EnumType.STRING) @Column(name = "online_visibility", nullable = false, length = 20)
    private Online online = Online.SAME_AS_LAST_SEEN;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected PresencePrivacy() {}

    public PresencePrivacy(UUID userId, Instant now) {
        this.userId = userId;
        this.updatedAt = now;
    }

    /** Defaults for a user who never saved settings (not persisted). */
    public static PresencePrivacy defaults(UUID userId) { return new PresencePrivacy(userId, Instant.EPOCH); }

    public UUID getUserId() { return userId; }
    public boolean isTypingEnabled() { return typingEnabled; }
    public LastSeen getLastSeen() { return lastSeen; }
    public Online getOnline() { return online; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void apply(Boolean typingEnabled, LastSeen lastSeen, Online online, Instant now) {
        if (typingEnabled != null) this.typingEnabled = typingEnabled;
        if (lastSeen != null) this.lastSeen = lastSeen;
        if (online != null) this.online = online;
        this.updatedAt = now;
    }
}
