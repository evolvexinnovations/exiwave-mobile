package com.exiwave.common.config;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Regression: the {@code exiwave.sms} block must bind (CI integration tests failed to start the app
 * when the Sms record gained a second constructor). Runs without Docker or a Spring context.
 */
class SmsPropertiesBindingTest {
    @Test
    void smsBlockBindsAllFields_includingOtpTemplate() {
        var src = new MapConfigurationPropertySource(Map.of(
                "exiwave.sms.provider", "sns",
                "exiwave.sms.sender-id", "EXIWVE",
                "exiwave.sms.entity-id", "1200000000000000001",
                "exiwave.sms.template-id", "1200000000000000002",
                "exiwave.sms.otp-template", "Your OTP is {#var#}"));
        var sms = new Binder(src).bind("exiwave.sms", Bindable.of(ExiWaveProperties.Sms.class)).get();
        assertThat(sms.provider()).isEqualTo("sns");
        assertThat(sms.senderId()).isEqualTo("EXIWVE");
        assertThat(sms.entityId()).isEqualTo("1200000000000000001");
        assertThat(sms.templateId()).isEqualTo("1200000000000000002");
        assertThat(sms.otpTemplate()).isEqualTo("Your OTP is {#var#}");
    }

    @Test
    void smsBlockBinds_whenOtpTemplateIsMissing() {
        var src = new MapConfigurationPropertySource(Map.of("exiwave.sms.provider", "none"));
        var sms = new Binder(src).bind("exiwave.sms", Bindable.of(ExiWaveProperties.Sms.class)).get();
        assertThat(sms.provider()).isEqualTo("none");
        assertThat(sms.otpTemplate()).isNull();
    }
}
