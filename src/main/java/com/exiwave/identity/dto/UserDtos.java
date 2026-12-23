package com.exiwave.identity.dto;

import com.exiwave.identity.PhotoVisibility;
import com.exiwave.identity.Visibility;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class UserDtos {
    private UserDtos() {}

    public record MeView(UUID id, String displayName, String about, String phoneRegion, String phoneNumber, String state,
                         Instant avatarUpdatedAt, PhotoVisibility photoVisibility, Instant createdAt, Instant deletionRequestedAt,
                         Visibility groupAddVisibility, Visibility aboutVisibility, boolean twoStepEnabled, String username,
                         List<String> languages, Visibility phoneVisibility, boolean avatarAnimated) {
        /** 23 Dec: {@code avatarAnimated} = the profile photo is an animated GIF (apps show a GIF badge and play it). */
        public MeView(UUID id, String displayName, String about, String phoneRegion, String phoneNumber, String state,
                      Instant avatarUpdatedAt, PhotoVisibility photoVisibility, Instant createdAt, Instant deletionRequestedAt,
                      Visibility groupAddVisibility, Visibility aboutVisibility, boolean twoStepEnabled, String username,
                      List<String> languages, Visibility phoneVisibility) {
            this(id, displayName, about, phoneRegion, phoneNumber, state, avatarUpdatedAt, photoVisibility, createdAt, deletionRequestedAt,
                    groupAddVisibility, aboutVisibility, twoStepEnabled, username, languages, phoneVisibility, false);
        }
    }

    /** Found by username: never the phone number (that's the point of usernames). */
    public record UsernameProfile(UUID id, String displayName, String username, String about, Instant avatarUpdatedAt, List<String> languages) {}

    /** What one user may see about another: id, display name, (WhatsApp-style) their number so the
     *  client can show it until the viewer saves them under a local name, and a cache-busting
     *  avatar timestamp (null when they have no photo). */
    public record PublicProfile(UUID id, String displayName, String about, String phoneNumber, Instant avatarUpdatedAt, List<String> languages) {
        public PublicProfile(UUID id, String displayName, String about, String phoneNumber, Instant avatarUpdatedAt) { this(id, displayName, about, phoneNumber, avatarUpdatedAt, List.of()); }
    }

    public record UpdateProfile(@Size(max = 80) String displayName, @Size(max = 200) String about, PhotoVisibility photoVisibility,
                                Visibility groupAddVisibility, Visibility aboutVisibility,
                                /** Up to 5 lower-case ISO 639 codes ("en", "te", …); null = unchanged, [] = clear. */
                                @Size(max = 5, message = "Pick up to 5 languages.") List<String> languages,
                                /** 4 Dec: who sees my phone number; null = unchanged. */
                                Visibility phoneVisibility) {
        public UpdateProfile(String displayName, String about, PhotoVisibility photoVisibility) { this(displayName, about, photoVisibility, null, null, null, null); }
        public UpdateProfile(String displayName, String about, PhotoVisibility photoVisibility, Visibility groupAddVisibility, Visibility aboutVisibility) {
            this(displayName, about, photoVisibility, groupAddVisibility, aboutVisibility, null, null);
        }
        public UpdateProfile(String displayName, String about, PhotoVisibility photoVisibility, Visibility groupAddVisibility, Visibility aboutVisibility, List<String> languages) {
            this(displayName, about, photoVisibility, groupAddVisibility, aboutVisibility, languages, null);
        }
    }
}
