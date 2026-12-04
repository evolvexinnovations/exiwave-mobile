package com.exiwave.identity;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.BotUsers;
import com.exiwave.identity.dto.UserDtos.PublicProfile;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The public profile exposes the number (WhatsApp-style), and hides deleted users. */
class UserServiceProfileTest {
    private static final Instant NOW = Instant.parse("2026-10-21T08:00:00Z");
    private final UserRepository users = mock(UserRepository.class);
    private final ProfilePrivacyService privacy = mock(ProfilePrivacyService.class);
    private final UserService service = new UserService(users, privacy, Clock.fixed(NOW, ZoneOffset.UTC));

    @Test
    void publicProfileExposesDisplayNameAndNumber() {
        User u = new User("hash", "IN", NOW);
        u.register("Ravi", "Kumar", "ravi@example.com", "h", 27, "India", "Telangana", "Hyderabad", false, NOW);
        u.setPhoneE164("+919000000000", NOW);
        when(users.findById(u.getId())).thenReturn(Optional.of(u));
        when(privacy.canSeePhoto(any(), any())).thenReturn(true);
        // 4 Dec: the number now follows the owner's phone-number privacy (default EVERYONE → allowed).
        when(privacy.canSeePhone(any(), any())).thenReturn(true);

        PublicProfile p = service.publicProfile(u.getId(), UUID.randomUUID());
        assertThat(p.displayName()).isEqualTo("Ravi Kumar");
        assertThat(p.phoneNumber()).isEqualTo("+919000000000");
    }

    /** 4 Dec (EXI-SIP Privacy Guard): when the owner's choice hides the number, the profile carries none. */
    @Test
    void publicProfileHidesNumberWhenPrivacySaysSo() {
        User u = new User("hash", "IN", NOW);
        u.register("Ravi", "Kumar", "ravi@example.com", "h", 27, "India", "Telangana", "Hyderabad", false, NOW);
        u.setPhoneE164("+919000000000", NOW);
        when(users.findById(u.getId())).thenReturn(Optional.of(u));
        UUID viewer = UUID.randomUUID();
        when(privacy.canSeePhone(u.getId(), viewer)).thenReturn(false);

        PublicProfile p = service.publicProfile(u.getId(), viewer);
        assertThat(p.displayName()).isEqualTo("Ravi Kumar");
        assertThat(p.phoneNumber()).isNull();
    }

    @Test
    void deletedUserIsNotFound() {
        User u = new User("hash", "IN", NOW);
        u.anonymize(NOW);
        when(users.findById(u.getId())).thenReturn(Optional.of(u));
        assertThatThrownBy(() -> service.publicProfile(u.getId(), UUID.randomUUID())).isInstanceOf(ApiException.class);
    }

    /** The games' computer players are app_user rows but never "there" for anyone: not active, no profile, filtered from batches. */
    @Test
    void botAccountsAreUnreachable() {
        UUID bot = BotUsers.ALL.get(0).id();
        User row = new User("bot:1", null, NOW);
        ReflectionTestUtils.setField(row, "id", bot);                                   // the seeded fixed id
        when(users.findById(bot)).thenReturn(Optional.of(row));
        when(users.findAllById(any())).thenReturn(List.of(row));
        assertThat(BotUsers.isBot(bot)).isTrue();
        assertThat(BotUsers.isBot(UUID.randomUUID())).isFalse();
        assertThat(BotUsers.nameOf(bot)).isEqualTo("Exi Bot Nova");
        assertThat(service.existsActive(bot)).isFalse();
        assertThat(service.publicProfiles(List.of(bot))).isEmpty();
        assertThatThrownBy(() -> service.publicProfile(bot, UUID.randomUUID())).isInstanceOf(ApiException.class).hasMessageContaining("User");
    }
}
