package com.exiwave.ops;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.stereotype.Component;

/**
 * When started with {@code --exiwave.migrate-only=true} (the ECS migration task), the context boots,
 * Flyway applies pending migrations during startup, and the process exits 0 — before any scheduler
 * or listener does work. A failed migration fails startup and so fails the deploy step.
 */
@Component
public class MigrateOnlyRunner implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(MigrateOnlyRunner.class);
    private final ConfigurableApplicationContext ctx;
    private final boolean migrateOnly;

    public MigrateOnlyRunner(ConfigurableApplicationContext ctx, @Value("${exiwave.migrate-only:false}") boolean migrateOnly) {
        this.ctx = ctx;
        this.migrateOnly = migrateOnly;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (!migrateOnly) return;
        log.info("migrate-only run complete; exiting");
        int code = SpringApplication.exit(ctx, () -> 0);
        System.exit(code);
    }
}
