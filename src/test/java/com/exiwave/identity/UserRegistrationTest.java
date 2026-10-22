package com.exiwave.identity;

import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

/** Unit tests for the registration field mapping on {@link User} (spec §5). */
class UserRegistrationTest {
    private static final Instant NOW = Instant.parse("2026-10-21T08:00:00Z");

    private static User fresh() {
        return new User("phash", "IN", NOW);
    }

    @Test
    void registerMapsFieldsAndDerivesDisplayName() {
        User u = fresh();
        u.register("Ravi", "Kumar", "ravi@example.com", "bcrypt-hash", 27, "India", "Telangana", "Hyderabad", true, NOW);
        assertThat(u.getFirstName()).isEqualTo("Ravi");
        assertThat(u.getLastName()).isEqualTo("Kumar");
        assertThat(u.getDisplayName()).isEqualTo("Ravi Kumar");
        assertThat(u.getEmail()).isEqualTo("ravi@example.com");
        assertThat(u.getPasswordHash()).isEqualTo("bcrypt-hash");
        assertThat(u.hasPassword()).isTrue();
        assertThat(u.getAge()).isEqualTo(27);
        assertThat(u.getCountry()).isEqualTo("India");
        assertThat(u.getStateRegion()).isEqualTo("Telangana");
        assertThat(u.getCity()).isEqualTo("Hyderabad");
        assertThat(u.isMarketingOptIn()).isTrue();
    }

    @Test
    void trimsNamesPreservesUnicodeAndNullsBlankLocation() {
        User u = fresh();
        u.register("  Ana  ", "  Díaz ", "ana@example.com", "h", 30, "Spain", "  ", "", false, NOW);
        assertThat(u.getFirstName()).isEqualTo("Ana");
        assertThat(u.getLastName()).isEqualTo("Díaz");       // non-ASCII preserved, not altered
        assertThat(u.getDisplayName()).isEqualTo("Ana Díaz");
        assertThat(u.getStateRegion()).isNull();
        assertThat(u.getCity()).isNull();
        assertThat(u.isMarketingOptIn()).isFalse();
    }

    @Test
    void anonymizeClearsEveryRegistrationField() {
        User u = fresh();
        u.register("Ravi", "Kumar", "ravi@example.com", "h", 27, "India", "Telangana", "Hyderabad", true, NOW);
        u.setPhoneE164("+919000000000", NOW);
        assertThat(u.getPhoneE164()).isEqualTo("+919000000000");
        u.anonymize(NOW);
        assertThat(u.getPhoneE164()).isNull();
        assertThat(u.getFirstName()).isNull();
        assertThat(u.getLastName()).isNull();
        assertThat(u.getAge()).isNull();
        assertThat(u.getCountry()).isNull();
        assertThat(u.getStateRegion()).isNull();
        assertThat(u.getCity()).isNull();
        assertThat(u.isMarketingOptIn()).isFalse();
        assertThat(u.getEmail()).isNull();
        assertThat(u.hasPassword()).isFalse();
        assertThat(u.getState()).isEqualTo(UserState.DELETED);
    }
}
