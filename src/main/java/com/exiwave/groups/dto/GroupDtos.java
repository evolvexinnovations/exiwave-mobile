package com.exiwave.groups.dto;

import com.exiwave.groups.GroupMember;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class GroupDtos {
    private GroupDtos() {}

    public record CreateGroup(@NotBlank @Size(max = 100) String name, @Size(max = 500) String description,
                              @Size(max = 255) List<UUID> inviteUserIds) {}

    public record UpdateGroup(Long expectedVersion, @Size(max = 100) String name, @Size(max = 500) String description,
                              Boolean onlyAdminsPost, Boolean onlyAdminsInvite) {}

    public record GroupView(UUID id, String name, String description, UUID createdBy, boolean onlyAdminsPost, boolean onlyAdminsInvite,
                            long memberCount, GroupMember.Role myRole, long version, Instant createdAt, Instant updatedAt, Instant avatarUpdatedAt) {}

    public record MemberView(UUID userId, String displayName, GroupMember.Role role, Instant joinedAt) {}

    public record InviteRequest(@NotEmpty @Size(max = 100) List<UUID> userIds) {}

    public record InviteView(UUID id, UUID groupId, String groupName, UUID inviterId, String state, Instant createdAt, Instant expiresAt) {}

    public record SetRole(@NotNull GroupMember.Role role) {}
}
