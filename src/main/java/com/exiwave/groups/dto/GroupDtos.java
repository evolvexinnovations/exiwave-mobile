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

    /** Who may do something in a group. Only values the backend can enforce are offered. */
    public enum Audience { ALL_MEMBERS, ADMINS_ONLY }

    /**
     * Group settings as seen by a member. {@code canEdit} tells the client whether to render editable
     * controls (owner/admin) or a read-only summary. Fixed policies are reported so the UI can show them.
     */
    public record GroupSettingsView(UUID groupId,
                                    boolean showReadReceipts, boolean trackReadReceipts, boolean showReadTimestamps, boolean showDeliveryInfo,
                                    boolean showTypingIndicators, boolean showRecordingIndicators,
                                    Audience whoCanSendMessages, Audience whoCanAddMembers, Audience whoCanEditGroupInfo,
                                    String lastSeenPolicy, String onlineStatusPolicy,
                                    boolean canEdit, UUID updatedBy, Instant updatedAt) {}

    /** Partial update; null = unchanged. Admin-only (validated on the server). */
    public record UpdateGroupSettings(Boolean showReadReceipts, Boolean trackReadReceipts, Boolean showReadTimestamps, Boolean showDeliveryInfo,
                                      Boolean showTypingIndicators, Boolean showRecordingIndicators,
                                      Audience whoCanSendMessages, Audience whoCanAddMembers) {}
}
