package com.exiwave;

import com.exiwave.common.config.ExiWaveProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * ExiWave backend: a modular monolith. Domain packages (identity, contacts, privacy, messaging,
 * groups, circles, realtime, calls, notifications, status, transfer, assistant, lists, memory,
 * backup, abuse, ops) depend on {@code common} and talk to each other only through service
 * interfaces and Spring application events — never through each other's repositories.
 */
@SpringBootApplication
@EnableJpaRepositories(basePackages = "com.exiwave", considerNestedRepositories = true)
@EntityScan(basePackages = "com.exiwave")
@EnableConfigurationProperties({ExiWaveProperties.class, com.exiwave.connect.ConnectProperties.class, com.exiwave.connect.trust.TrustProperties.class})
@EnableScheduling
@EnableAsync
public class ExiWaveApplication {
    public static void main(String[] args) {
        // All server-side time handling is UTC; user-facing zones come from policy/reminder settings.
        java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("UTC"));
        SpringApplication.run(ExiWaveApplication.class, args);
    }
}
