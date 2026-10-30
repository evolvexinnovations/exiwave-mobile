package com.exiwave.identity.sms;

import com.exiwave.common.config.ExiWaveProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.services.sns.SnsClient;

@Configuration
public class SmsProviderConfig {
    private static final Logger log = LoggerFactory.getLogger(SmsProviderConfig.class);

    @Bean
    public SmsProvider smsProvider(ExiWaveProperties props, org.springframework.core.env.Environment env,
                                   com.fasterxml.jackson.databind.ObjectMapper json) {
        String p = props.sms().provider() == null ? "none" : props.sms().provider();
        return switch (p) {
            case "log-metadata" -> new SmsProvider() {
                // Dev only: logs that a code was *requested* for a region, never the code or number.
                public boolean sendOtp(String e164, String code) {
                    log.info("sms(dev) otp requested, number-suffix=***{}", e164.substring(Math.max(0, e164.length() - 2)));
                    return true;
                }
                public String name() { return "log-metadata"; }
            };
            case "sns" -> {
                // Region + credentials from the default provider chain (ECS task role; AWS_REGION env).
                SnsClient sns = SnsClient.create();
                yield new SnsSmsProvider(sns, props.sms().senderId(), props.sms().entityId(), props.sms().templateId(), props.sms().otpTemplate());
            }
            case "msg91" -> new Msg91SmsProvider(
                    java.net.http.HttpClient.newBuilder().connectTimeout(java.time.Duration.ofSeconds(5)).build(), json,
                    env.getProperty("exiwave.sms.msg91.url", Msg91SmsProvider.DEFAULT_URL),
                    env.getProperty("exiwave.sms.msg91.auth-key"),
                    env.getProperty("exiwave.sms.msg91.template-id"),
                    env.getProperty("exiwave.sms.msg91.otp-var", "otp"));
            case "none" -> new SmsProvider() {
                public boolean sendOtp(String e164, String code) { return false; }
                public String name() { return "none"; }
            };
            default -> throw new IllegalStateException("Unknown SMS provider: " + p);
        };
    }
}
