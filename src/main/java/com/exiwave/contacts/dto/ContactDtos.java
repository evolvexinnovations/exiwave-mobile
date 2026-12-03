package com.exiwave.contacts.dto;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class ContactDtos {
    private ContactDtos() {}

    /**
     * Discovery request: SHA-256 hex digests of E.164 numbers computed on the device. The server
     * re-keys them with its pepper, matches, and forgets the request. Max 500 per call.
     */
    public record DiscoverRequest(@NotEmpty @Size(max = 500) List<@Pattern(regexp = "[0-9a-fA-F]{64}") String> digests) {}

    public record DiscoveredContact(String digest, UUID userId, String displayName, boolean alreadyContact) {}

    /**
     * {@code selfDigest} (TC-324): when one of the asked numbers is the caller's OWN registered number, its digest —
     * so a phone can show "Me · your ExiWave account" instead of offering to invite yourself. Only ever the caller's
     * own number; other people's private details are never added. Null when not asked.
     */
    public record DiscoverResponse(List<DiscoveredContact> matches, String selfDigest) {
        public DiscoverResponse(List<DiscoveredContact> matches) { this(matches, null); }
    }

    public record AddContactRequest(@NotNull UUID userId, @Size(max = 80) String alias) {}

    public record ContactView(UUID userId, String displayName, String about, String alias, Instant addedAt, boolean blocked, List<String> languages) {}

    public record BlockView(UUID userId, String displayName, Instant blockedAt) {}
}
