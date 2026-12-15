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
                                    boolean canEdit, UUID updatedBy, Instant updatedAt,
                                    boolean joinApproval, long pendingJoinRequests) {}

    /** Partial update; null = unchanged. Admin-only (validated on the server). */
    public record UpdateGroupSettings(Boolean showReadReceipts, Boolean trackReadReceipts, Boolean showReadTimestamps, Boolean showDeliveryInfo,
                                      Boolean showTypingIndicators, Boolean showRecordingIndicators,
                                      Audience whoCanSendMessages, Audience whoCanAddMembers, Boolean joinApproval) {
        public UpdateGroupSettings(Boolean showReadReceipts, Boolean trackReadReceipts, Boolean showReadTimestamps, Boolean showDeliveryInfo,
                                   Boolean showTypingIndicators, Boolean showRecordingIndicators, Audience whoCanSendMessages, Audience whoCanAddMembers) {
            this(showReadReceipts, trackReadReceipts, showReadTimestamps, showDeliveryInfo, showTypingIndicators, showRecordingIndicators, whoCanSendMessages, whoCanAddMembers, null);
        }
    }

    /** The group's invite link (token + a shareable URL). */
    public record InviteLinkView(UUID groupId, String token, String url, Instant createdAt) {}

    /** What a link shows before joining: enough to decide, nothing about the members. */
    public record GroupPreview(UUID id, String name, String description, long memberCount, Instant avatarUpdatedAt,
                               boolean joinApproval, boolean alreadyMember, boolean requestPending) {}

    /**
     * 15 Dec (tester TC9): what the public invite page (www.exiwave.org/g/<token>) may show to anyone holding the link,
     * without signing in: the group's name, how many members, and whether an admin approves new members. Nothing
     * about who the members are, and no description.
     */
    public record PublicGroupPreview(String name, long memberCount, boolean joinApproval) {}

    /** JOINED (you're in) or REQUESTED (an admin must approve). */
    public record JoinResult(String status, GroupView group) {}

    public record JoinRequestView(UUID userId, String displayName, Instant requestedAt) {}
}
