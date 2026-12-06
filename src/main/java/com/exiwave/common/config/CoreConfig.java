package com.exiwave.common.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

import java.time.Clock;
import java.util.Arrays;
import java.util.concurrent.Executor;
import java.util.concurrent.ThreadPoolExecutor;

@Configuration
public class CoreConfig {
    private static final Logger log = LoggerFactory.getLogger(CoreConfig.class);

    @Bean
    public Clock clock() {
        return Clock.systemUTC();
    }

    /** Bounded pool for fire-and-forget work (push dispatch, fan-out). Caller runs when saturated. */
    @Bean(name = "backgroundExecutor")
    public Executor backgroundExecutor() {
        ThreadPoolTaskExecutor ex = new ThreadPoolTaskExecutor();
        ex.setThreadNamePrefix("exi-bg-");
        ex.setCorePoolSize(4);
        ex.setMaxPoolSize(16);
        ex.setQueueCapacity(1000);
        ex.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        ex.setWaitForTasksToCompleteOnShutdown(true);
        ex.setAwaitTerminationSeconds(20);
        ex.initialize();
        return ex;
    }

    @Bean
    public ThreadPoolTaskScheduler taskScheduler() {
        ThreadPoolTaskScheduler s = new ThreadPoolTaskScheduler();
        s.setThreadNamePrefix("exi-sched-");
        s.setPoolSize(4);
        s.setWaitForTasksToCompleteOnShutdown(true);
        s.setAwaitTerminationSeconds(20);
        s.initialize();
        return s;
    }

    /** Refuse to start with unsafe configuration. */
    @Bean
    public StartupGuard startupGuard(ExiWaveProperties props, Environment env) {
        boolean prod = Arrays.asList(env.getActiveProfiles()).contains("prod");
        String secret = props.security().jwtSecret();
        if (secret == null || secret.getBytes().length < 32) {
            throw new IllegalStateException("EXIWAVE_JWT_SECRET must be set and at least 32 bytes");
        }
        if (props.security().hashPepper() == null || props.security().hashPepper().length() < 16) {
            throw new IllegalStateException("EXIWAVE_HASH_PEPPER must be set and at least 16 characters");
        }
        if (prod) {
            String devCode = props.auth().otp().devCode();
            var testNumbers = props.auth().otp().testNumbers();
            boolean devCodeSet = devCode != null && !devCode.isBlank();
            boolean testNumbersSet = testNumbers != null && !testNumbers.isEmpty();
            // A dev OTP code is dangerous on prod only if it works for ANY number. It is allowed
            // when locked to an explicit test-number allowlist (pre-launch, while real SMS/DLT is
            // pending). An open dev code (no allowlist, or an explicit "*" wildcard that means the
            // same thing) is refused outright — M-06: this used to let "*" through with only a log
            // warning, which is exactly the every-number case the empty-list branch above refuses.
            if (devCodeSet && !testNumbersSet) {
                throw new IllegalStateException(
                        "EXIWAVE_OTP_DEV_CODE must not be set on the prod profile unless EXIWAVE_OTP_TEST_NUMBERS "
                                + "restricts it to an allowlist");
            }
            if (devCodeSet && testNumbers.contains("*")) {
                throw new IllegalStateException(
                        "EXIWAVE_OTP_TEST_NUMBERS must not be \"*\" on the prod profile — that opens EXIWAVE_OTP_DEV_CODE "
                                + "to every phone number, the same as leaving it unset. List the specific test numbers instead.");
            }
            if (devCodeSet) {
                log.warn("OTP dev code is enabled on prod for {} allowlisted test number(s); remove "
                        + "EXIWAVE_OTP_DEV_CODE and EXIWAVE_OTP_TEST_NUMBERS before public launch", testNumbers.size());
            }
            if (secret.startsWith("dev-only")) {
                throw new IllegalStateException("Development JWT secret used on prod profile");
            }
            if ("none".equals(props.sms().provider())) {
                log.warn("SMS provider is 'none': OTP sign-in is non-functional until a provider is configured");
            }
        }
        return new StartupGuard();
    }

    public static final class StartupGuard {}
}
