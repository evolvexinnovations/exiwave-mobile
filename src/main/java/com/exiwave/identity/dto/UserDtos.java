package com.exiwave.identity.dto;

import com.exiwave.identity.PhotoVisibility;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

public final class UserDtos {
    private UserDtos() {}

    public record MeView(UUID id, String displayName, String about, String phoneRegion, String phoneNumber, String state,
                         Instant avatarUpdatedAt, PhotoVisibility photoVisibility, Instant createdAt, Instant deletionRequestedAt) {}

    /** What one user may see about another: id, display name, (WhatsApp-style) their number so the
     *  client can show it until the viewer saves them under a local name, and a cache-busting
     *  avatar timestamp (null when they have no photo). */
    public record PublicProfile(UUID id, String displayName, String about, String phoneNumber, Instant avatarUpdatedAt) {}

    public record UpdateProfile(@Size(max = 80) String displayName, @Size(max = 200) String about, PhotoVisibility photoVisibility) {}
}
