package com.exiwave.presence;

import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.realtime.PresenceService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

/** Personal Last Seen / Online privacy is enforced on the only endpoint that reveals presence. */
class PresencePrivacyServiceTest {
    private final PresenceRepositories.Settings settings = mock(PresenceRepositories.Settings.class);
    private final PresenceRepositories.Exceptions exceptions = mock(PresenceRepositories.Exceptions.class);
    private final RelationshipQuery rel = mock(RelationshipQuery.class);
    private final DeviceRepository devices = mock(DeviceRepository.class);
    private final PresenceService presence = mock(PresenceService.class);
    private final Clock clock = Clock.fixed(Instant.parse("2026-10-28T10:00:00Z"), ZoneOffset.UTC);
    private PresencePrivacyService svc;
    private final UUID target = UUID.randomUUID(), viewer = UUID.randomUUID();
    private final Instant seen = Instant.parse("2026-10-28T09:30:00Z");

    @BeforeEach
    void setUp() {
        svc = new PresencePrivacyService(settings, exceptions, rel, devices, presence, clock);
        Device d = mock(Device.class);
        when(d.getLastSeenAt()).thenReturn(seen);
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(target)).thenReturn(List.of(d));
        when(presence.isUserOnline(target)).thenReturn(true);
    }

    private PresencePrivacyService.PresenceView view() { return svc.presenceOf(new AuthenticatedUser(viewer, UUID.randomUUID(), UUID.randomUUID()), target); }

    private void rule(PresencePrivacy.LastSeen ls, PresencePrivacy.Online on) {
        PresencePrivacy p = new PresencePrivacy(target, clock.instant());
        p.apply(null, ls, on, clock.instant());
        when(settings.findById(target)).thenReturn(Optional.of(p));
    }

    @Test
    void defaults_hideFromNonContacts_evenGroupMates() {
        when(settings.findById(target)).thenReturn(Optional.empty()); // defaults: CONTACTS / SAME_AS_LAST_SEEN
        var v = view();
        assertThat(v.online()).isNull();
        assertThat(v.lastSeenAt()).isNull();
        verifyNoInteractions(presence);
    }

    @Test
    void contact_seesBoth() {
        when(settings.findById(target)).thenReturn(Optional.empty());
        when(rel.isContact(target, viewer)).thenReturn(true);
        var v = view();
        assertThat(v.online()).isTrue();
        assertThat(v.lastSeenAt()).isEqualTo(seen);
    }

    @Test
    void contactsExcept_hidesFromExcluded() {
        rule(PresencePrivacy.LastSeen.CONTACTS_EXCEPT, PresencePrivacy.Online.SAME_AS_LAST_SEEN);
        when(rel.isContact(target, viewer)).thenReturn(true);
        when(exceptions.existsByUserIdAndExcludedId(target, viewer)).thenReturn(true);
        var v = view();
        assertThat(v.lastSeenAt()).isNull();
        assertThat(v.online()).isNull();
    }

    @Test
    void nobody_butOnlineEveryone_showsOnlineOnly() {
        rule(PresencePrivacy.LastSeen.NOBODY, PresencePrivacy.Online.EVERYONE);
        var v = view();
        assertThat(v.lastSeenAt()).isNull();
        assertThat(v.online()).isTrue();
    }

    @Test
    void block_hidesEverything_evenForEveryone() {
        rule(PresencePrivacy.LastSeen.EVERYONE, PresencePrivacy.Online.EVERYONE);
        when(rel.isBlockedEitherDirection(viewer, target)).thenReturn(true);
        var v = view();
        assertThat(v.lastSeenAt()).isNull();
        assertThat(v.online()).isNull();
    }
}
