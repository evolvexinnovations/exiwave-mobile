package com.exiwave.ops;

import com.exiwave.assistant.AssistantService;
import com.exiwave.calls.CallService;
import com.exiwave.calls.CallSessionRepository;
import com.exiwave.common.audit.AuditEventRepository;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.idempotency.IdempotencyRecordRepository;
import com.exiwave.groups.GroupService;
import com.exiwave.identity.AccountLifecycleService;
import com.exiwave.identity.AuthSessionRepository;
import com.exiwave.identity.OtpChallengeRepository;
import com.exiwave.lists.ReminderService;
import com.exiwave.messaging.MessagingService;
import com.exiwave.notifications.NotificationService;
import com.exiwave.privacy.PolicyRepositories;
import com.exiwave.status.StatusService;
import com.exiwave.transfer.TransferService;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.util.function.IntSupplier;

/**
 * Retention enforcement. Every content-bearing or temporary table has an explicit expiry and is swept
 * here in bounded batches. Safe to run on every ECS task concurrently (batches are small, deletes are
 * idempotent, claims use SKIP LOCKED where ordering matters).
 *
 * Retention summary (see docs/PRIVACY_AND_RETENTION.md):
 *  message envelopes/deliveries: until acknowledged by every device or queue-retention (7d)
 *  status posts: 24h            transfer blobs: until completed or 24h; session rows 7d after
 *  call sessions: 90d metadata  push outbox: 7d       OTP challenges: on expiry     sessions: 30d after expiry
 *  audit events: audit-retention (180d)   idempotency: 24h   assistant confirmations: 2m   reminders: 30d after firing
 */
@Component
public class RetentionJobs {
    private static final Logger log = LoggerFactory.getLogger(RetentionJobs.class);
    private static final int BATCH = 500;

    private final MessagingService messaging;
    private final StatusService status;
    private final TransferService transfer;
    private final CallService calls;
    private final CallSessionRepository callSessions;
    private final NotificationService notifications;
    private final OtpChallengeRepository otps;
    private final AuthSessionRepository sessions;
    private final AuditEventRepository audit;
    private final IdempotencyRecordRepository idempotency;
    private final AssistantService assistant;
    private final ReminderService reminders;
    private final com.exiwave.memory.ConversationHistoryService conversations;
    private final GroupService groups;
    private final PolicyRepositories.Overrides overrides;
    private final AccountLifecycleService lifecycle;
    private final TransactionTemplate tx;
    private final ExiWaveProperties props;
    private final Clock clock;
    private final MeterRegistry metrics;

    public RetentionJobs(MessagingService messaging, StatusService status, TransferService transfer, CallService calls, CallSessionRepository callSessions,
                         NotificationService notifications, OtpChallengeRepository otps, AuthSessionRepository sessions, AuditEventRepository audit,
                         IdempotencyRecordRepository idempotency, AssistantService assistant, ReminderService reminders,
                         com.exiwave.memory.ConversationHistoryService conversations, GroupService groups,
                         PolicyRepositories.Overrides overrides, AccountLifecycleService lifecycle, TransactionTemplate tx, ExiWaveProperties props,
                         Clock clock, MeterRegistry metrics) {
        this.messaging = messaging;
        this.status = status;
        this.transfer = transfer;
        this.calls = calls;
        this.callSessions = callSessions;
        this.notifications = notifications;
        this.otps = otps;
        this.sessions = sessions;
        this.audit = audit;
        this.idempotency = idempotency;
        this.assistant = assistant;
        this.reminders = reminders;
        this.conversations = conversations;
        this.groups = groups;
        this.overrides = overrides;
        this.lifecycle = lifecycle;
        this.tx = tx;
        this.props = props;
        this.clock = clock;
        this.metrics = metrics;
    }

    /** Fast sweeps: call timeouts, message expiry. */
    @Scheduled(fixedDelayString = "PT5S", initialDelayString = "PT15S")
    public void frequent() {
        run("calls.sweep", () -> calls.sweep(BATCH));
        run("messaging.expire", () -> messaging.expire(BATCH));
    }

    @Scheduled(fixedDelayString = "${exiwave.retention.cleanup-interval:PT60S}", initialDelayString = "PT30S")
    public void regular() {
        run("status.expire", () -> status.expire(BATCH));
        run("transfer.expire", () -> transfer.expire(BATCH));
        run("assistant.confirmations", assistant::purgeExpired);
        run("otp.expired", () -> tx.execute(s -> otps.deleteExpired(clock.instant().minus(Duration.ofHours(1)))));
        run("idempotency.expired", () -> tx.execute(s -> idempotency.deleteExpired(clock.instant())));
        run("policy.overrides", () -> tx.execute(s -> overrides.deleteExpired(clock.instant().minus(Duration.ofDays(1)))));
        run("groups.invites", groups::expireInvites);
    }

    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT2M")
    public void hourly() {
        run("sessions.stale", () -> tx.execute(s -> sessions.deleteStale(clock.instant().minus(Duration.ofDays(30)))));
        run("push.outbox", () -> notifications.purgeOld(Duration.ofDays(7)));
        run("calls.history", () -> tx.execute(s -> callSessions.deleteEndedBefore(clock.instant().minus(Duration.ofDays(90)))));
        run("reminders.finished", reminders::purgeFinished);
        run("assistant.turns", conversations::purgeOld);
        run("audit.retention", () -> tx.execute(s -> audit.deleteOlderThan(clock.instant().minus(props.retention().auditRetention()))));
        run("accounts.purge", () -> lifecycle.purgeDueAccounts(50));
    }

    private void run(String name, IntSupplier job) {
        try {
            int n = job.getAsInt();
            if (n > 0) {
                metrics.counter("exiwave.retention.rows", "job", name).increment(n);
                log.info("retention job={} rows={}", name, n);
            }
        } catch (RuntimeException e) {
            metrics.counter("exiwave.retention.failures", "job", name).increment();
            log.error("retention job={} failed", name, e);
        }
    }
}
