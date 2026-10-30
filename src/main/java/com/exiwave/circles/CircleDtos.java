package com.exiwave.circles;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class CircleDtos {
    private CircleDtos() {}

    public record CreateCircle(@NotBlank @Size(max = 100) String name,
                               @NotNull @Pattern(regexp = "FAMILY|FRIENDS|INTEREST|TRAVEL|EVENT|OTHER") String kind,
                               @Size(max = 500) String description,
                               /** Primary purpose. Required by the app; optional here so older app versions keep working. Never grants verification. */
                               @Pattern(regexp = "GOVERNMENT|JOBS|EDUCATION|BUSINESS") String sector) {
        public CreateCircle(String name, String kind, String description) { this(name, kind, description, null); }
    }
    public record UpdateCircle(@Size(max = 100) String name, @Size(max = 500) String description,
                               @Pattern(regexp = "GOVERNMENT|JOBS|EDUCATION|BUSINESS") String sector) {
        public UpdateCircle(String name, String description) { this(name, description, null); }
    }
    public record CircleView(UUID id, String name, String kind, String description, UUID createdBy, long memberCount,
                             CircleMember.Role myRole, String myState, Instant createdAt, Instant updatedAt,
                             String sector, com.exiwave.circles.verification.VerificationDtos.BadgeView verification,
                             UUID announcementGroupId) {}
    public record MemberView(UUID userId, String displayName, CircleMember.Role role, String state, Instant joinedAt) {}
    public record InviteMembers(@NotEmpty @Size(max = 100) List<UUID> userIds) {}
    public record CreateItem(@NotNull @Pattern(regexp = "UPDATE|TASK|EVENT") String type, @NotBlank @Size(max = 200) String title,
                             @Size(max = 2000) String body, Instant startsAt, Instant endsAt, Instant dueAt, UUID assignedTo) {}
    public record UpdateItem(@Size(max = 200) String title, @Size(max = 2000) String body, Instant startsAt, Instant endsAt,
                             Instant dueAt, UUID assignedTo, Boolean completed) {}
    public record ItemView(UUID id, UUID circleId, String type, String title, String body, Instant startsAt, Instant endsAt, Instant dueAt,
                           UUID assignedTo, Instant completedAt, UUID createdBy, Instant createdAt, Instant updatedAt, long version) {}
}
