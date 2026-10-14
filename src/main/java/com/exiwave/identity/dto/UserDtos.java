package com.exiwave.identity.dto;

import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

public final class UserDtos {
    private UserDtos() {}

    public record MeView(UUID id, String displayName, String about, String phoneRegion, String state, Instant createdAt,
                         Instant deletionRequestedAt) {}

    /** What one user may see about another: id and display name only. */
    public record PublicProfile(UUID id, String displayName, String about) {}

    public record UpdateProfile(@Size(max = 80) String displayName, @Size(max = 200) String about) {}
}
