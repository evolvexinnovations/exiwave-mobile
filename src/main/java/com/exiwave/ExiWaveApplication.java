package com.exiwave;

import com.exiwave.common.config.ExiWaveProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * ExiWave backend: a modular monolith. Domain packages (identity, contacts, privacy, messaging,
 * groups, circles, realtime, calls, notifications, status, transfer, assistant, lists, memory,
 * backup, abuse, ops) depend on {@code common} and talk to each other only through service
 * interfaces and Spring application events — never through each other's repositories.
 */
@SpringBootApplication
@EnableConfigurationProperties(ExiWaveProperties.class)
@EnableScheduling
@EnableAsync
public class ExiWaveApplication {
    public static void main(String[] args) {
        SpringApplication.run(ExiWaveApplication.class, args);
    }
}
