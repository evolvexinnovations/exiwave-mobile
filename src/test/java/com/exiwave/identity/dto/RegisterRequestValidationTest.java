package com.exiwave.identity.dto;

import com.exiwave.identity.Platform;
import com.exiwave.identity.dto.AuthDtos.DeviceInfo;
import com.exiwave.identity.dto.AuthDtos.RegisterRequest;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.util.Set;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/** Bean-validation tests for {@link RegisterRequest} — the backend never trusts the client for eligibility (spec §5.5). */
class RegisterRequestValidationTest {
    private static ValidatorFactory factory;
    private static Validator validator;

    @BeforeAll
    static void setUp() {
        factory = Validation.buildDefaultValidatorFactory();
        validator = factory.getValidator();
    }

    @AfterAll
    static void tearDown() {
        factory.close();
    }

    private static final DeviceInfo DEVICE = new DeviceInfo("Pixel", Platform.ANDROID, "1.0.0");

    private static RegisterRequest valid() {
        return new RegisterRequest("Ravi", "Kumar", "ravi@example.com", "secret12", 27,
                "India", "Telangana", "Hyderabad", "+919000000000", false, DEVICE, null);
    }

    private static Set<String> invalidFields(RegisterRequest r) {
        return validator.validate(r).stream().map(v -> v.getPropertyPath().toString()).collect(Collectors.toSet());
    }

    @Test
    void acceptsAValidRequest() {
        assertThat(validator.validate(valid())).isEmpty();
    }

    @Test
    void rejectsUnderage() {
        RegisterRequest r = new RegisterRequest("Ravi", "Kumar", "r@e.com", "secret12", 12,
                "India", "T", "H", "+919000000000", false, DEVICE, null);
        assertThat(invalidFields(r)).contains("age");
    }

    @Test
    void rejectsImpossibleAge() {
        RegisterRequest r = new RegisterRequest("Ravi", "Kumar", "r@e.com", "secret12", 200,
                "India", "T", "H", "+919000000000", false, DEVICE, null);
        assertThat(invalidFields(r)).contains("age");
    }

    @Test
    void rejectsBlankNamesAndCountry() {
        RegisterRequest r = new RegisterRequest("  ", "", "r@e.com", "secret12", 27,
                "", "T", "H", "+919000000000", false, DEVICE, null);
        assertThat(invalidFields(r)).contains("firstName", "lastName", "country");
    }

    @Test
    void rejectsBadEmailAndShortPassword() {
        RegisterRequest r = new RegisterRequest("Ravi", "Kumar", "not-an-email", "short", 27,
                "India", "T", "H", "+919000000000", false, DEVICE, null);
        assertThat(invalidFields(r)).contains("email", "password");
    }

    @Test
    void rejectsMissingPhoneAndDevice() {
        RegisterRequest r = new RegisterRequest("Ravi", "Kumar", "r@e.com", "secret12", 27,
                "India", "T", "H", "", false, null, null);
        assertThat(invalidFields(r)).contains("phoneNumber", "device");
    }
}
