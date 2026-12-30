package com.exiwave.status;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.Contact;
import com.exiwave.contacts.ContactRepository;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import com.exiwave.transfer.TransferService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageImpl;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/**
 * Unit coverage for status rules, in particular the media additions: a status may pin one uploaded
 * STATUS transfer whose lifetime then follows the status (24 h) and which is freed on delete / expiry;
 * visibility (audience, contacts, blocks) is decided in one place and reused by the relay.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class StatusServiceTest {
    @Mock StatusRepositories.Posts posts;
    @Mock StatusRepositories.Audiences audiences;
    @Mock StatusRepositories.Views views;
    @Mock ContactRepository contacts;
    @Mock RelationshipQuery relationships;
    @Mock DeviceRepository devices;
    @Mock RateLimiter rateLimiter;
    @Mock AuditService audit;
    @Mock ApplicationEventPublisher events;
    @Mock ExiWaveProperties props;
    @Mock TransferService transfers;
    @Mock StatusRepositories.Likes likes;
    @Mock UserRepository users;

    private final Clock clock = Clock.fixed(Instant.parse("2026-10-25T09:00:00Z"), ZoneOffset.UTC);
    private final UUID me = UUID.randomUUID();
    private final UUID friend = UUID.randomUUID();
    private final UUID stranger = UUID.randomUUID();
    private final AuthenticatedUser principal = new AuthenticatedUser(me, UUID.randomUUID(), UUID.randomUUID());
    private StatusService service;
    private StatusVisibility visibility;

    private static final String CT = Base64.getEncoder().encodeToString("{\"text\":\"hi\"}".getBytes());

    @BeforeEach
    void setUp() {
        when(props.status()).thenReturn(new ExiWaveProperties.Status(Duration.ofHours(24), 1024 * 1024));
        when(posts.save(any(StatusPost.class))).thenAnswer(inv -> inv.getArgument(0));
        when(contacts.findByOwnerIdOrderByCreatedAtDesc(eq(me), any())).thenReturn(new PageImpl<>(List.of(new Contact(me, friend, null, clock.instant()))));
        when(relationships.blockedEitherDirectionAmong(any(), anyList())).thenReturn(Set.of());
        when(relationships.isContact(me, friend)).thenReturn(true);
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(any())).thenReturn(List.of());
        when(views.findByStatusId(any())).thenReturn(List.of());
        visibility = new StatusVisibility(posts, audiences, relationships, clock);
        service = new StatusService(posts, audiences, views, contacts, relationships, devices, rateLimiter, audit, events, props, clock, visibility, transfers, likes, users);
    }

    private StatusService.CreateStatus textReq() {
        return new StatusService.CreateStatus("text", CT, "CONTACTS", null, null);
    }

    private StatusService.CreateStatus mediaReq(UUID transferId) {
        return new StatusService.CreateStatus("image", CT, "CONTACTS", null, null, transferId);
    }

    // ---- create ----

    @Test
    void create_text_doesNotTouchTransfers_expiresIn24h() {
        var own = service.create(principal, textReq());
        assertThat(own.mediaTransferId()).isNull();
        assertThat(own.expiresAt()).isEqualTo(clock.instant().plus(Duration.ofHours(24)));
        assertThat(own.ciphertext()).isEqualTo(CT);
        verifyNoInteractions(transfers);
    }

    @Test
    void create_withMedia_pinsTransferToStatusExpiry_andStoresReference() {
        UUID transferId = UUID.randomUUID();
        var own = service.create(principal, mediaReq(transferId));
        assertThat(own.mediaTransferId()).isEqualTo(transferId);
        ArgumentCaptor<Instant> exp = ArgumentCaptor.forClass(Instant.class);
        verify(transfers).pinToStatus(eq(me), eq(transferId), eq(own.id()), exp.capture());
        assertThat(exp.getValue()).isEqualTo(own.expiresAt());
        ArgumentCaptor<StatusPost> saved = ArgumentCaptor.forClass(StatusPost.class);
        verify(posts).save(saved.capture());
        assertThat(saved.getValue().getMediaTransferId()).isEqualTo(transferId);
    }

    @Test
    void create_withMedia_capsTtlAtConfiguredMax_andPinsToThatExpiry() {
        UUID transferId = UUID.randomUUID();
        var req = new StatusService.CreateStatus("video", CT, "CONTACTS", null, 86400, transferId); // asks for the max; cannot exceed 24 h
        var own = service.create(principal, req);
        assertThat(own.expiresAt()).isEqualTo(clock.instant().plus(Duration.ofHours(24)));
        verify(transfers).pinToStatus(eq(me), eq(transferId), any(), eq(own.expiresAt()));
    }

    @Test
    void create_withMedia_whenPinRejected_doesNotSavePost() {
        UUID transferId = UUID.randomUUID();
        doThrow(ApiException.badRequest("Media upload not found.")).when(transfers).pinToStatus(any(), any(), any(), any());
        assertThatThrownBy(() -> service.create(principal, mediaReq(transferId))).isInstanceOf(ApiException.class);
        verify(posts, never()).save(any());
    }

    @Test
    void create_rejectsNonBase64_andOversizePayload() {
        assertThatThrownBy(() -> service.create(principal, new StatusService.CreateStatus("text", "***not base64***", "CONTACTS", null, null)))
                .isInstanceOf(ApiException.class);
        String big = Base64.getEncoder().encodeToString(new byte[1024 * 1024 + 1]);
        assertThatThrownBy(() -> service.create(principal, new StatusService.CreateStatus("text", big, "CONTACTS", null, null)))
                .isInstanceOf(ApiException.class);
        verifyNoInteractions(transfers);
    }

    @Test
    void create_selectedAudience_requiresAtLeastOnePerson() {
        assertThatThrownBy(() -> service.create(principal, new StatusService.CreateStatus("text", CT, "SELECTED", List.of(), null)))
                .isInstanceOf(ApiException.class);
    }

    // ---- delete / expire free the media ----

    @Test
    void delete_ownMediaStatus_releasesTransferImmediately() {
        StatusPost p = new StatusPost(me, "image", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        p.attachMedia(UUID.randomUUID());
        when(posts.findById(p.getId())).thenReturn(Optional.of(p));
        service.delete(principal, p.getId());
        assertThat(p.isVisible(clock.instant())).isFalse();
        verify(transfers).releaseStatusMedia(List.of(p.getId()));
    }

    @Test
    void delete_textStatus_doesNotCallTransfers() {
        StatusPost p = new StatusPost(me, "text", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(posts.findById(p.getId())).thenReturn(Optional.of(p));
        service.delete(principal, p.getId());
        verify(transfers, never()).releaseStatusMedia(any());
    }

    @Test
    void delete_someoneElsesStatus_isNotFound_andKeepsMedia() {
        StatusPost p = new StatusPost(friend, "image", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        p.attachMedia(UUID.randomUUID());
        when(posts.findById(p.getId())).thenReturn(Optional.of(p));
        assertThatThrownBy(() -> service.delete(principal, p.getId())).isInstanceOf(ApiException.class);
        verify(transfers, never()).releaseStatusMedia(any());
    }

    @Test
    void expire_releasesMediaBeforeDeletingPosts() {
        List<UUID> ids = List.of(UUID.randomUUID(), UUID.randomUUID());
        when(posts.expiredIds(eq(clock.instant()), any())).thenReturn(ids);
        when(posts.deleteByIds(ids)).thenReturn(2);
        assertThat(service.expire(100)).isEqualTo(2);
        var order = inOrder(transfers, posts);
        order.verify(transfers).releaseStatusMedia(ids);
        order.verify(posts).deleteByIds(ids);
    }

    @Test
    void expire_nothingToDo_skipsTransfers() {
        when(posts.expiredIds(any(), any())).thenReturn(List.of());
        assertThat(service.expire(100)).isZero();
        verifyNoInteractions(transfers);
    }

    // ---- visibility (shared with the relay for media downloads) ----

    @Test
    void visibility_authorAlways_contactsByRule_strangersNever() {
        StatusPost p = new StatusPost(me, "image", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(posts.findById(p.getId())).thenReturn(Optional.of(p));
        assertThat(visibility.canViewStatus(p.getId(), me)).isTrue();
        assertThat(visibility.canViewStatus(p.getId(), friend)).isTrue();
        assertThat(visibility.canViewStatus(p.getId(), stranger)).isFalse();
    }

    @Test
    void visibility_blockedContact_cannotSeeOrDownload() {
        StatusPost p = new StatusPost(me, "image", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(posts.findById(p.getId())).thenReturn(Optional.of(p));
        when(relationships.isBlockedEitherDirection(me, friend)).thenReturn(true);
        assertThat(visibility.canViewStatus(p.getId(), friend)).isFalse();
    }

    @Test
    void visibility_selectedAndExceptListsAreHonoured() {
        StatusPost sel = new StatusPost(me, "image", new byte[]{1}, "SELECTED", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        StatusPost exc = new StatusPost(me, "image", new byte[]{1}, "CONTACTS_EXCEPT", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(posts.findById(sel.getId())).thenReturn(Optional.of(sel));
        when(posts.findById(exc.getId())).thenReturn(Optional.of(exc));
        when(audiences.existsByStatusIdAndUserId(sel.getId(), friend)).thenReturn(false);
        when(audiences.existsByStatusIdAndUserId(exc.getId(), friend)).thenReturn(true);
        assertThat(visibility.canViewStatus(sel.getId(), friend)).isFalse();
        assertThat(visibility.canViewStatus(exc.getId(), friend)).isFalse();
        when(audiences.existsByStatusIdAndUserId(sel.getId(), friend)).thenReturn(true);
        when(audiences.existsByStatusIdAndUserId(exc.getId(), friend)).thenReturn(false);
        assertThat(visibility.canViewStatus(sel.getId(), friend)).isTrue();
        assertThat(visibility.canViewStatus(exc.getId(), friend)).isTrue();
    }

    @Test
    void visibility_deletedOrExpiredStatus_blocksMediaDownloadEvenForAuthor() {
        StatusPost expired = new StatusPost(me, "image", new byte[]{1}, "CONTACTS", clock.instant().minus(Duration.ofDays(2)), clock.instant().minus(Duration.ofHours(1)));
        StatusPost deleted = new StatusPost(me, "image", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        deleted.delete(clock.instant());
        when(posts.findById(expired.getId())).thenReturn(Optional.of(expired));
        when(posts.findById(deleted.getId())).thenReturn(Optional.of(deleted));
        assertThat(visibility.canViewStatus(expired.getId(), me)).isFalse();
        assertThat(visibility.canViewStatus(deleted.getId(), friend)).isFalse();
        assertThat(visibility.canViewStatus(UUID.randomUUID(), me)).isFalse();
    }

    // ---- feed / view carry the media reference ----

    @Test
    void feed_includesMediaTransferId_andSkipsInvisible() {
        StatusPost visible = new StatusPost(friend, "image", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        visible.attachMedia(UUID.randomUUID());
        StatusPost hidden = new StatusPost(friend, "text", new byte[]{1}, "SELECTED", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(relationships.isContact(friend, me)).thenReturn(true);
        when(audiences.existsByStatusIdAndUserId(hidden.getId(), me)).thenReturn(false);
        when(posts.activeByAuthors(anyList(), any(), any())).thenReturn(List.of(visible, hidden));
        var feed = service.feed(principal, 50);
        assertThat(feed).hasSize(1);
        assertThat(feed.get(0).mediaTransferId()).isEqualTo(visible.getMediaTransferId());
        assertThat(feed.get(0).viewed()).isFalse();
    }

    @Test
    void view_recordsViewOnce_forNonAuthors() {
        StatusPost p = new StatusPost(friend, "image", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(relationships.isContact(friend, me)).thenReturn(true);
        when(posts.findById(p.getId())).thenReturn(Optional.of(p));
        when(views.existsById(any())).thenReturn(false);
        service.view(principal, p.getId());
        verify(views).save(any(StatusView.class));
    }

    // ---- likes ----

    private final AuthenticatedUser friendPrincipal = new AuthenticatedUser(friend, UUID.randomUUID(), UUID.randomUUID());

    /** A status of mine that my contact (friend) can see. */
    private StatusPost myStatus() {
        StatusPost p = new StatusPost(me, "text", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(posts.findById(p.getId())).thenReturn(Optional.of(p));
        return p;
    }

    @Test
    void like_new_recordsViewAndLike_notifiesAuthorOnce() {
        StatusPost p = myStatus();
        Device d1 = mock(Device.class), d2 = mock(Device.class);
        UUID dev1 = UUID.randomUUID(), dev2 = UUID.randomUUID();
        when(d1.getId()).thenReturn(dev1);
        when(d2.getId()).thenReturn(dev2);
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me)).thenReturn(List.of(d1, d2));
        User liker = mock(User.class);
        when(liker.getDisplayName()).thenReturn("Asha");
        when(users.findById(friend)).thenReturn(Optional.of(liker));
        when(views.existsById(any())).thenReturn(false);
        when(likes.insertReactionIfAbsent(eq(p.getId()), eq(friend), any(), isNull())).thenReturn(1);
        when(likes.countByStatusId(p.getId())).thenReturn(3L);

        var res = service.like(friendPrincipal, p.getId());

        assertThat(res.liked()).isTrue();
        assertThat(res.likeCount()).isEqualTo(3);
        verify(rateLimiter).check("status:like:" + friend, 500, Duration.ofDays(1));
        verify(views).save(any(StatusView.class));
        ArgumentCaptor<Object> ev = ArgumentCaptor.forClass(Object.class);
        verify(events, times(3)).publishEvent(ev.capture());
        var push = ev.getAllValues().stream().filter(DomainEvents.PushRequested.class::isInstance).map(DomainEvents.PushRequested.class::cast).toList();
        assertThat(push).singleElement().satisfies(e -> {
            assertThat(e.userId()).isEqualTo(me);
            assertThat(e.onlyDeviceId()).isNull();
            assertThat(e.type()).isEqualTo("status.like");
            assertThat(e.dedupeKey()).isEqualTo("slike:" + p.getId() + ":" + friend);
            assertThat(e.data()).isEqualTo(java.util.Map.of("statusId", p.getId().toString(), "likerId", friend.toString()));
            assertThat(e.highPriority()).isFalse();
            assertThat(e.bypassQuietHours()).isFalse();
        });
        var frames = ev.getAllValues().stream().filter(DomainEvents.RealtimeFrame.class::isInstance).map(DomainEvents.RealtimeFrame.class::cast).toList();
        assertThat(frames).extracting(DomainEvents.RealtimeFrame::deviceId).containsExactly(dev1, dev2);
        assertThat(frames).allSatisfy(f -> {
            assertThat(f.userId()).isEqualTo(me);
            assertThat(f.type()).isEqualTo("status.like");
            assertThat(f.payload()).isEqualTo(java.util.Map.of("statusId", p.getId().toString(), "likerId", friend.toString(), "likerName", "Asha"));
        });
    }

    @Test
    void like_again_isIdempotent_noSecondNotification_noDuplicateView() {
        StatusPost p = myStatus();
        when(views.existsById(any())).thenReturn(true);
        when(likes.insertReactionIfAbsent(eq(p.getId()), eq(friend), any(), isNull())).thenReturn(0);
        when(likes.countByStatusId(p.getId())).thenReturn(1L);
        var res = service.like(friendPrincipal, p.getId());
        assertThat(res.liked()).isTrue();
        assertThat(res.likeCount()).isEqualTo(1);
        verify(views, never()).save(any());
        verifyNoInteractions(events);
    }

    @Test
    void like_ownStatus_isBadRequest() {
        StatusPost p = myStatus();
        assertThatThrownBy(() -> service.like(principal, p.getId())).isInstanceOf(ApiException.class).hasMessageContaining("own status");
        verify(likes, never()).insertIfAbsent(any(), any(), any());
        verifyNoInteractions(events);
    }

    @Test
    void like_invisibleOrExpiredOrMissing_isNotFound() {
        StatusPost sel = new StatusPost(friend, "text", new byte[]{1}, "SELECTED", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(relationships.isContact(friend, me)).thenReturn(true);
        when(audiences.existsByStatusIdAndUserId(sel.getId(), me)).thenReturn(false);
        when(posts.findById(sel.getId())).thenReturn(Optional.of(sel));
        StatusPost expired = new StatusPost(friend, "text", new byte[]{1}, "CONTACTS", clock.instant().minus(Duration.ofDays(2)), clock.instant().minus(Duration.ofHours(1)));
        when(posts.findById(expired.getId())).thenReturn(Optional.of(expired));
        for (UUID id : List.of(sel.getId(), expired.getId(), UUID.randomUUID())) {
            assertThatThrownBy(() -> service.like(principal, id)).isInstanceOf(ApiException.class).hasMessageContaining("Status");
            assertThatThrownBy(() -> service.unlike(principal, id)).isInstanceOf(ApiException.class);
        }
        verify(likes, never()).insertIfAbsent(any(), any(), any());
    }

    @Test
    void unlike_removesLike_returnsCount_withoutNotifying() {
        StatusPost p = myStatus();
        when(likes.countByStatusId(p.getId())).thenReturn(0L);
        var res = service.unlike(friendPrincipal, p.getId());
        assertThat(res.liked()).isFalse();
        assertThat(res.likeCount()).isZero();
        verify(likes).deleteLike(p.getId(), friend);
        verifyNoInteractions(events);
    }

    @Test
    void mine_reportsLikeCount_andViewsWithLikedFlag_keepingViewerIds() {
        StatusPost p = new StatusPost(me, "text", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(posts.activeByAuthor(eq(me), any())).thenReturn(List.of(p));
        Instant t1 = clock.instant().plusSeconds(10), t2 = clock.instant().plusSeconds(20);
        when(views.findByStatusId(p.getId())).thenReturn(List.of(new StatusView(p.getId(), stranger, t2), new StatusView(p.getId(), friend, t1)));
        when(likes.findByStatusId(p.getId())).thenReturn(List.of(new StatusLike(p.getId(), friend, t2)));
        var own = service.mine(principal).get(0);
        assertThat(own.viewCount()).isEqualTo(2);
        assertThat(own.viewers()).containsExactly(stranger, friend);
        assertThat(own.likeCount()).isEqualTo(1);
        assertThat(own.views()).containsExactly(new StatusService.ViewEntry(friend, t1, true, null), new StatusService.ViewEntry(stranger, t2, false, null));
    }

    @Test
    void viewEntries_likeWithoutViewRow_stillListed() {
        UUID s = UUID.randomUUID();
        Instant at = clock.instant();
        assertThat(StatusService.viewEntries(List.of(), List.of(new StatusLike(s, friend, at))))
                .containsExactly(new StatusService.ViewEntry(friend, at, true, null));
    }

    @Test
    void cleanEmoji_acceptsOneEmoji_rejectsText() {
        assertThat(StatusService.cleanEmoji(null)).isNull();
        assertThat(StatusService.cleanEmoji(" 😍 ")).isEqualTo("😍");
        assertThat(StatusService.cleanEmoji("❤️")).isEqualTo("❤️");
        assertThat(StatusService.cleanEmoji("👍🏽")).isEqualTo("👍🏽");
        assertThat(StatusService.cleanEmoji("👩‍💻")).isEqualTo("👩‍💻");
        for (String bad : new String[]{"hi", "a😍", "😍 😍", "<b>", "1"})
            org.assertj.core.api.Assertions.assertThatThrownBy(() -> StatusService.cleanEmoji(bad)).isInstanceOf(com.exiwave.common.error.ApiException.class);
    }

    @Test
    void feedAndView_carryMyLikedFlag() {
        StatusPost liked = new StatusPost(friend, "text", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        StatusPost other = new StatusPost(friend, "text", new byte[]{1}, "CONTACTS", clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(relationships.isContact(friend, me)).thenReturn(true);
        when(posts.activeByAuthors(anyList(), any(), any())).thenReturn(List.of(liked, other));
        when(likes.reactionsAmong(eq(me), anyList())).thenReturn(List.of(new StatusLike(liked.getId(), me, clock.instant(), "😂")));
        var feed = service.feed(principal, 50);
        assertThat(feed).extracting(StatusService.StatusItem::liked).containsExactly(true, false);
        assertThat(feed).extracting(StatusService.StatusItem::reaction).containsExactly("😂", null);

        when(posts.findById(liked.getId())).thenReturn(Optional.of(liked));
        when(likes.findById(new StatusLike.Key(liked.getId(), me))).thenReturn(Optional.of(new StatusLike(liked.getId(), me, clock.instant())));
        assertThat(service.view(principal, liked.getId()).liked()).isTrue();
    }

    @Test
    void eraseUserData_removesTheirLikes() {
        when(posts.idsByAuthor(friend)).thenReturn(List.of());
        service.eraseUserData(friend);
        verify(likes).deleteByUser(friend);
        verify(views).deleteByViewer(friend);
    }
}
