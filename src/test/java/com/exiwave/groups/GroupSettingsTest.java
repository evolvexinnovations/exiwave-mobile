package com.exiwave.groups;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.dto.GroupDtos.*;
import com.exiwave.identity.UserService;
import com.exiwave.privacy.CommunicationAuthorizationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Group settings: defaults, admin-only authorization (role looked up server-side), consistency rules, audit + propagation. */
class GroupSettingsTest {
    private final GroupRepositories.Groups groups = mock(GroupRepositories.Groups.class);
    private final GroupRepositories.Members members = mock(GroupRepositories.Members.class);
    private final AuditService audit = mock(AuditService.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final Clock clock = Clock.fixed(Instant.parse("2026-10-28T10:00:00Z"), ZoneOffset.UTC);
    private GroupService service;

    private final UUID owner = UUID.randomUUID(), admin = UUID.randomUUID(), member = UUID.randomUUID();
    private GroupChat g;

    private static AuthenticatedUser u(UUID id) { return new AuthenticatedUser(id, UUID.randomUUID(), UUID.randomUUID()); }

    @BeforeEach
    void setUp() {
        service = new GroupService(groups, members, mock(GroupRepositories.Invites.class), mock(UserService.class),
                mock(CommunicationAuthorizationService.class), mock(RateLimiter.class), audit, events, clock,
                mock(GroupRepositories.InviteLinks.class), mock(GroupRepositories.JoinRequests.class), null, "https://www.exiwave.org/g/");
        g = new GroupChat("Team", "", owner, clock.instant());
        when(groups.findById(g.getId())).thenReturn(Optional.of(g));
        when(groups.save(any(GroupChat.class))).thenAnswer(i -> i.getArgument(0));
        when(members.findByGroupIdAndUserId(g.getId(), owner)).thenReturn(Optional.of(new GroupMember(g.getId(), owner, GroupMember.Role.OWNER, owner, clock.instant())));
        when(members.findByGroupIdAndUserId(g.getId(), admin)).thenReturn(Optional.of(new GroupMember(g.getId(), admin, GroupMember.Role.ADMIN, owner, clock.instant())));
        when(members.findByGroupIdAndUserId(g.getId(), member)).thenReturn(Optional.of(new GroupMember(g.getId(), member, GroupMember.Role.MEMBER, owner, clock.instant())));
        when(members.memberIds(g.getId())).thenReturn(List.of(owner, admin, member));
    }

    @Test
    void newGroup_hasWhatsAppDefaults() {
        GroupSettingsView v = service.settings(u(member), g.getId());
        assertThat(v.showReadReceipts()).isTrue();
        assertThat(v.trackReadReceipts()).isTrue();
        assertThat(v.showReadTimestamps()).isTrue();
        assertThat(v.showDeliveryInfo()).isTrue();
        assertThat(v.showTypingIndicators()).isTrue();
        assertThat(v.showRecordingIndicators()).isTrue();
        assertThat(v.whoCanSendMessages()).isEqualTo(Audience.ALL_MEMBERS);
        assertThat(v.whoCanAddMembers()).isEqualTo(Audience.ADMINS_ONLY);
        assertThat(v.whoCanEditGroupInfo()).isEqualTo(Audience.ADMINS_ONLY);
        assertThat(v.lastSeenPolicy()).isEqualTo("PERSONAL");
        assertThat(v.canEdit()).isFalse();
        GroupMembershipQuery.GroupPrivacy p = service.privacy(g.getId());
        assertThat(p.collectReads()).isTrue();
        assertThat(p.reportReads()).isTrue();
        assertThat(p.readTimestamps()).isTrue();
        assertThat(p.deliveryInfo()).isTrue();
    }

    @Test
    void ordinaryMember_cannotChangeSettings_andNothingChanges() {
        assertThatThrownBy(() -> service.updateSettings(u(member), g.getId(), new UpdateGroupSettings(false, false, false, null, false, null, null, null)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PERMISSION_DENIED));
        assertThat(g.isShowReadReceipts()).isTrue();
        assertThat(g.isShowTyping()).isTrue();
        verify(groups, never()).save(any());
        verifyNoInteractions(audit);
    }

    @Test
    void nonMember_getsNotFound() {
        UUID stranger = UUID.randomUUID();
        when(members.findByGroupIdAndUserId(g.getId(), stranger)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.settings(u(stranger), g.getId())).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.updateSettings(u(stranger), g.getId(), new UpdateGroupSettings(true, null, null, null, null, null, null, null)))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void admin_updates_auditsAndPropagates() {
        GroupSettingsView v = service.updateSettings(u(admin), g.getId(), new UpdateGroupSettings(null, null, null, false, false, false, Audience.ADMINS_ONLY, Audience.ALL_MEMBERS));
        assertThat(v.showDeliveryInfo()).isFalse();
        assertThat(v.showTypingIndicators()).isFalse();
        assertThat(v.showRecordingIndicators()).isFalse();
        assertThat(v.whoCanSendMessages()).isEqualTo(Audience.ADMINS_ONLY);
        assertThat(v.whoCanAddMembers()).isEqualTo(Audience.ALL_MEMBERS);
        assertThat(v.canEdit()).isTrue();
        assertThat(v.updatedBy()).isEqualTo(admin);
        verify(audit).record(eq(admin), any(), eq("GROUP_SETTINGS_UPDATED"), eq("group"), eq(g.getId().toString()), eq("SUCCESS"), contains("showTyping"));
        ArgumentCaptor<Object> ev = ArgumentCaptor.forClass(Object.class);
        verify(events, atLeastOnce()).publishEvent(ev.capture());
        assertThat(ev.getAllValues()).anySatisfy(e -> {
            assertThat(e).isInstanceOf(DomainEvents.GroupEvent.class);
            assertThat(((DomainEvents.GroupEvent) e).type()).isEqualTo("group.settings-updated");
            assertThat(((DomainEvents.GroupEvent) e).memberIds()).containsExactlyInAnyOrder(owner, admin, member);
        });
        // sender policy is the same flag messaging enforces
        assertThat(service.canPost(g.getId(), member)).isFalse();
        assertThat(service.canPost(g.getId(), admin)).isTrue();
    }

    @Test
    void noOpUpdate_doesNotAuditOrEmit() {
        service.updateSettings(u(owner), g.getId(), new UpdateGroupSettings(true, true, true, true, true, true, Audience.ALL_MEMBERS, Audience.ADMINS_ONLY));
        verifyNoInteractions(audit);
        verify(events, never()).publishEvent(any(Object.class));
    }

    @Test
    void showingReaders_turnsOnTracking_andStoppingTracking_hidesReaders() {
        // From a group whose admin had turned everything off.
        g.applySettings(false, false, false, null, null, null, null, null, owner, clock.instant());
        service.updateSettings(u(owner), g.getId(), new UpdateGroupSettings(true, null, null, null, null, null, null, null));
        assertThat(g.isShowReadReceipts()).isTrue();
        assertThat(g.isTrackReadReceipts()).isTrue();
        assertThat(service.privacy(g.getId()).reportReads()).isTrue();
        assertThat(service.privacy(g.getId()).readTimestamps()).as("timestamps are a separate opt-in").isFalse();

        service.updateSettings(u(owner), g.getId(), new UpdateGroupSettings(null, null, true, null, null, null, null, null));
        assertThat(service.privacy(g.getId()).readTimestamps()).isTrue();

        service.updateSettings(u(owner), g.getId(), new UpdateGroupSettings(null, false, null, null, null, null, null, null));
        assertThat(g.isTrackReadReceipts()).isFalse();
        assertThat(g.isShowReadReceipts()).isFalse();
        GroupMembershipQuery.GroupPrivacy p = service.privacy(g.getId());
        assertThat(p.reportReads()).isFalse();
        assertThat(p.readTimestamps()).as("timestamps never leak when receipts are off").isFalse();
    }

    @Test
    void contradictoryRequest_isRejected() {
        assertThatThrownBy(() -> service.updateSettings(u(owner), g.getId(), new UpdateGroupSettings(true, false, null, null, null, null, null, null)))
                .isInstanceOf(ApiException.class);
        assertThat(g.isShowReadReceipts()).as("unchanged (on by default)").isTrue();
    }

    @Test
    void deletedOrUnknownGroup_isClosed() {
        UUID unknown = UUID.randomUUID();
        when(groups.findById(unknown)).thenReturn(Optional.empty());
        assertThat(service.privacy(unknown)).isEqualTo(GroupMembershipQuery.GroupPrivacy.CLOSED);
        g.delete(clock.instant());
        assertThat(service.privacy(g.getId())).isEqualTo(GroupMembershipQuery.GroupPrivacy.CLOSED);
    }
}
