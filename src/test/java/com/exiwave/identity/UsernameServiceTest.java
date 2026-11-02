package com.exiwave.identity;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

/** Username rules, availability, setting (uniqueness) and lookup without exposing the phone number. */
class UsernameServiceTest {
    private final UserRepository users = mock(UserRepository.class);
    private final ProfilePrivacyService privacy = mock(ProfilePrivacyService.class);
    private final RateLimiter rateLimiter = mock(RateLimiter.class);
    private final AuditService audit = mock(AuditService.class);
    private final Clock clock = Clock.fixed(Instant.parse("2026-11-02T10:00:00Z"), ZoneOffset.UTC);
    private final UsernameService service = new UsernameService(users, privacy, rateLimiter, audit, clock);
    private final AuthenticatedUser me = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());

    private User user(UUID id, UserState state) {
        User u = mock(User.class);
        when(u.getId()).thenReturn(id);
        when(u.getState()).thenReturn(state);
        return u;
    }

    @Test
    void normalize() {
        assertThat(UsernameService.normalize(null)).isNull();
        assertThat(UsernameService.normalize("  @Ravi_K ")).isEqualTo("ravi_k");
        assertThat(UsernameService.normalize("asha")).isEqualTo("asha");
    }

    @Test
    void rules() {
        for (String ok : List.of("abc", "a12", "ravi.k", "r_a.v_i", "a".repeat(30), "12a")) assertThat(UsernameService.problem(ok)).as(ok).isNull();
        for (String bad : List.of("ab", "a".repeat(31), "123", ".abc", "abc.", "_abc", "abc_", "a..b", "a._b", "a__b", "ab c", "ABC", "ab-c"))
            assertThat(UsernameService.problem(bad)).as(bad).startsWith("Use 3–30");
        assertThat(UsernameService.problem(null)).startsWith("Use 3–30");
        for (String reserved : List.of("exiwave", "admin", "support", "exiwave_team", "exiwavex")) assertThat(UsernameService.problem(reserved)).as(reserved).isEqualTo("That username is reserved.");
        assertThat(UsernameService.problem("myexiwave")).isNull();
    }

    @Test
    void available() {
        when(users.findByUsername("free")).thenReturn(Optional.empty());
        UUID other = UUID.randomUUID();
        User taken = user(other, UserState.ACTIVE);
        when(users.findByUsername("taken")).thenReturn(Optional.of(taken));
        User mine = user(me.userId(), UserState.ACTIVE);
        when(users.findByUsername("mine")).thenReturn(Optional.of(mine));
        assertThat(service.available(me, "@Free")).isTrue();
        assertThat(service.available(me, "taken")).isFalse();
        assertThat(service.available(me, "mine")).isTrue();
        assertThat(service.available(me, "x")).isFalse();
        verify(rateLimiter, times(4)).check("username:check:" + me.userId(), 120, Duration.ofHours(1));
        verify(users, never()).findByUsername("x");
    }

    @Test
    void set_normalisesSavesAndAudits() {
        User u = user(me.userId(), UserState.ACTIVE);
        when(users.findById(me.userId())).thenReturn(Optional.of(u));
        when(users.findByUsername("ravi_k")).thenReturn(Optional.empty());
        assertThat(service.set(me, " @Ravi_K ")).isEqualTo("ravi_k");
        verify(u).setUsername("ravi_k", clock.instant());
        verify(users).save(u);
        verify(audit).success(me.userId(), me.deviceId(), "USERNAME_SET", "user", me.userId().toString());
        verify(rateLimiter).check("username:set:" + me.userId(), 10, Duration.ofDays(1));
    }

    @Test
    void set_keepingYourOwnName_isFine_blankClearsIt() {
        User u = user(me.userId(), UserState.ACTIVE);
        when(users.findById(me.userId())).thenReturn(Optional.of(u));
        when(users.findByUsername("ravi")).thenReturn(Optional.of(u));
        assertThat(service.set(me, "ravi")).isEqualTo("ravi");
        for (String blank : new String[]{null, "  "}) {
            clearInvocations(u, users, audit);
            assertThat(service.set(me, blank)).isNull();
            verify(u).setUsername(null, clock.instant());
            verify(users).save(u);
            verifyNoInteractions(audit);
        }
    }

    @Test
    void set_refusesBadReservedAndTaken() {
        User u = user(me.userId(), UserState.ACTIVE);
        when(users.findById(me.userId())).thenReturn(Optional.of(u));
        User other = user(UUID.randomUUID(), UserState.ACTIVE);
        when(users.findByUsername("taken")).thenReturn(Optional.of(other));
        assertThatThrownBy(() -> service.set(me, "a")).satisfies(t -> assertThat(((ApiException) t).code()).isEqualTo(ErrorCode.BAD_REQUEST));
        assertThatThrownBy(() -> service.set(me, "admin")).hasMessage("That username is reserved.");
        assertThatThrownBy(() -> service.set(me, "taken")).hasMessage("That username is taken.")
                .satisfies(t -> assertThat(((ApiException) t).code()).isEqualTo(ErrorCode.CONFLICT));
        verify(users, never()).save(any());
        verifyNoInteractions(audit);
        when(users.findById(me.userId())).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.set(me, "fine")).satisfies(t -> assertThat(((ApiException) t).code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
    }

    @Test
    void find_respectsProfilePrivacy_andHidesGoneAccounts() {
        UUID id = UUID.randomUUID();
        User u = user(id, UserState.ACTIVE);
        when(u.getDisplayName()).thenReturn("Ravi");
        when(u.getUsername()).thenReturn("ravi");
        when(u.getAbout()).thenReturn("Hello");
        when(u.getAvatarUpdatedAt()).thenReturn(clock.instant());
        when(u.getLanguages()).thenReturn(List.of("te"));
        when(users.findByUsername("ravi")).thenReturn(Optional.of(u));
        when(privacy.canSeeAbout(id, me.userId())).thenReturn(true);
        when(privacy.canSeePhoto(id, me.userId())).thenReturn(true);
        var p = service.find(me, "@RAVI");
        assertThat(p.id()).isEqualTo(id);
        assertThat(p.displayName()).isEqualTo("Ravi");
        assertThat(p.username()).isEqualTo("ravi");
        assertThat(p.about()).isEqualTo("Hello");
        assertThat(p.avatarUpdatedAt()).isEqualTo(clock.instant());
        assertThat(p.languages()).containsExactly("te");
        verify(rateLimiter).check("username:find:" + me.userId(), 60, Duration.ofHours(1));

        when(privacy.canSeeAbout(id, me.userId())).thenReturn(false);
        when(privacy.canSeePhoto(id, me.userId())).thenReturn(false);
        var hidden = service.find(me, "ravi");
        assertThat(hidden.about()).isNull();
        assertThat(hidden.avatarUpdatedAt()).isNull();

        for (UserState gone : List.of(UserState.DELETED, UserState.SUSPENDED)) {
            when(u.getState()).thenReturn(gone);
            assertThatThrownBy(() -> service.find(me, "ravi")).satisfies(t -> assertThat(((ApiException) t).code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
        }
        assertThatThrownBy(() -> service.find(me, "nobody_here")).satisfies(t -> assertThat(((ApiException) t).code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
        assertThatThrownBy(() -> service.find(me, null)).satisfies(t -> assertThat(((ApiException) t).code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
        assertThatThrownBy(() -> service.find(me, "x")).satisfies(t -> assertThat(((ApiException) t).code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
        verify(users, never()).findByUsername("x");
    }
}
