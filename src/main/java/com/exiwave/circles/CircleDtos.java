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

    /**
     * TC-247: name (+ description, images) is all a community needs. {@code kind} and {@code sector} are optional
     * (older apps still send them; sector is classification only and never grants verification).
     */
    public record CreateCircle(@NotBlank @Size(max = 100) String name,
                               @Pattern(regexp = "FAMILY|FRIENDS|INTEREST|TRAVEL|EVENT|OTHER") String kind,
                               @Size(max = 500) String description,
                               @Pattern(regexp = "GOVERNMENT|JOBS|EDUCATION|BUSINESS") String sector,
                               @Size(max = 32) @Pattern(regexp = "[A-Z_]{0,32}") String category,
                               @Size(max = 200) String website,
                               @Size(max = 1000) String info,
                               @Size(max = 2000) String rules) {
        public CreateCircle(String name, String kind, String description) { this(name, kind, description, null, null, null, null, null); }
        public CreateCircle(String name, String kind, String description, String sector) { this(name, kind, description, sector, null, null, null, null); }
    }
    public record UpdateCircle(@Size(max = 100) String name, @Size(max = 500) String description,
                               @Pattern(regexp = "GOVERNMENT|JOBS|EDUCATION|BUSINESS") String sector,
                               @Size(max = 32) @Pattern(regexp = "[A-Z_]{0,32}") String category,
                               @Size(max = 200) String website,
                               @Size(max = 1000) String info,
                               @Size(max = 2000) String rules,
                               /* 3 Dec: who may create groups (owner/admins change it). */
                               @Pattern(regexp = "ADMINS|MODERATORS|MEMBERS") String groupCreatePolicy) {
        public UpdateCircle(String name, String description) { this(name, description, null, null, null, null, null, null); }
        public UpdateCircle(String name, String description, String sector) { this(name, description, sector, null, null, null, null, null); }
        public UpdateCircle(String name, String description, String sector, String category, String website, String info, String rules) {
            this(name, description, sector, category, website, info, rules, null);
        }
    }
    public record CircleView(UUID id, String name, String kind, String description, UUID createdBy, long memberCount,
                             CircleMember.Role myRole, String myState, Instant createdAt, Instant updatedAt,
                             String sector, com.exiwave.circles.verification.VerificationDtos.BadgeView verification,
                             UUID announcementGroupId,
                             /* TC-247 (added last so older apps ignore them) */
                             long groupCount, Instant avatarUpdatedAt, Instant coverUpdatedAt, String category, String website,
                             String info, String rules, UUID ownerId, String ownerName,
                             /* 3 Dec (added last): who may create groups, and whether the viewer may. */
                             String groupCreatePolicy, boolean canCreateGroups) {}
    public record MemberView(UUID userId, String displayName, CircleMember.Role role, String state, Instant joinedAt) {}
    /** One page of the Members tab: {@code fullList} = false when an ordinary member sees only the people who run it. */
    public record MemberPage(List<MemberView> items, int page, int size, long totalItems, boolean hasNext, long memberCount, boolean fullList) {}
    public record InviteMembers(@NotEmpty @Size(max = 100) List<UUID> userIds) {}
    public record CreateItem(@NotNull @Pattern(regexp = "UPDATE|TASK|EVENT|ANNOUNCEMENT") String type, @NotBlank @Size(max = 200) String title,
                             @Size(max = 2000) String body, Instant startsAt, Instant endsAt, Instant dueAt, UUID assignedTo) {}
    public record UpdateItem(@Size(max = 200) String title, @Size(max = 2000) String body, Instant startsAt, Instant endsAt,
                             Instant dueAt, UUID assignedTo, Boolean completed, Boolean pinned) {
        public UpdateItem(String title, String body, Instant startsAt, Instant endsAt, Instant dueAt, UUID assignedTo, Boolean completed) {
            this(title, body, startsAt, endsAt, dueAt, assignedTo, completed, null);
        }
    }
    public record ItemView(UUID id, UUID circleId, String type, String title, String body, Instant startsAt, Instant endsAt, Instant dueAt,
                           UUID assignedTo, Instant completedAt, UUID createdBy, Instant createdAt, Instant updatedAt, long version,
                           Instant pinnedAt) {}
}
