package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;
import io.micrometer.core.instrument.MeterRegistry;
import org.apache.kafka.clients.admin.AdminClient;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.ListOffsetsResult;
import org.apache.kafka.clients.admin.OffsetSpec;
import org.apache.kafka.common.KafkaFuture;
import org.apache.kafka.common.TopicPartition;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.Collectors;

/**
 * Super-admin "Kafka" stats (App Admin console, 10 Dec): real consumer-group lag — how many records
 * each group's consumers haven't yet processed on {@code exiwave.message.created} — plus the already-
 * wired publish/consume counters (MessageEventKafkaBridge / MessageEventConsumers). Lag is the honest
 * "delay" number the user asked for: it's the gap between what was published and what each group has
 * actually committed, read straight from the cluster via AdminClient (admin/metadata only, no data path).
 * Only exists while {@code exiwave.kafka.enabled=true} (see KafkaConfig); AppAdminService treats this
 * bean's absence as "Kafka not enabled" and reports that plainly instead of a stack trace.
 *
 * The AdminClient itself is built lazily here, on first real use (a super admin opening the Kafka tab),
 * never as a Spring {@code @Bean} - see the 10 Dec note on KafkaConfig: building it eagerly risked taking
 * the whole backend down if the cluster config was ever briefly wrong, which is exactly what happened.
 */
@Service
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class KafkaAdminStatsService {
    /** The delivery consumer groups (MessageEventConsumers, 23 Dec). */
    public static final List<String> CONSUMER_GROUPS = DeliveryTopics.GROUPS;

    private final ExiWaveProperties props;
    private final MeterRegistry metrics;
    private final KafkaPublishHealth health;
    private volatile AdminClient admin;

    private final org.springframework.beans.factory.ObjectProvider<MessageOutboxRelay> relay;

    public KafkaAdminStatsService(ExiWaveProperties props, MeterRegistry metrics, KafkaPublishHealth health,
                                  org.springframework.beans.factory.ObjectProvider<MessageOutboxRelay> relay) {
        this.relay = relay;
        this.props = props;
        this.metrics = metrics;
        this.health = health;
    }

    /** Lazy and cached - never invoked during Spring startup, only when stats() actually runs. */
    private synchronized AdminClient adminClient() {
        if (admin == null) {
            Map<String, Object> cfg = new HashMap<>();
            cfg.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, props.kafka().bootstrapServers());
            KafkaConfig.security(cfg, props);
            admin = AdminClient.create(cfg);
        }
        return admin;
    }

    public record GroupStats(String group, String topic, int partitionCount, long lag, boolean hasCommittedOffsets) {}
    public record LastErrorView(String type, String message, String at, String topic) {}
    /** {@code outboxPending} (23 Dec): events saved but not yet accepted by Kafka; {@code deadLettered}: gave up after every retry. */
    public record Stats(boolean enabled, double published, double consumedTotal, double publishFailed, List<GroupStats> groups, LastErrorView lastError,
                        long outboxPending, double deadLettered) {}

    public Stats stats() {
        String topic = props.kafka().topicMessageCreated();
        List<GroupStats> groups = CONSUMER_GROUPS.stream().map(g -> groupLag(g, topic)).collect(Collectors.toList());
        double published = counter("exiwave.kafka.published");
        double publishFailed = counter("exiwave.kafka.publish_failed");
        double consumedTotal = metrics.find("exiwave.kafka.consumed").counters().stream().mapToDouble(c -> c.count()).sum();
        KafkaPublishHealth.LastError le = health.lastError();
        LastErrorView lastError = le == null ? null : new LastErrorView(le.type(), le.message(), le.at().toString(), le.topic());
        long pending = -1;
        try { MessageOutboxRelay r = relay.getIfAvailable(); if (r != null) pending = r.pending(); } catch (RuntimeException ignored) { /* stats only */ }
        double dead = metrics.find("exiwave.kafka.dead_lettered").counters().stream().mapToDouble(c -> c.count()).sum();
        return new Stats(true, published, consumedTotal, publishFailed, groups, lastError, pending, dead);
    }

    private GroupStats groupLag(String group, String topic) {
        try {
            AdminClient client = adminClient();
            Map<TopicPartition, org.apache.kafka.clients.consumer.OffsetAndMetadata> committed =
                    get(client.listConsumerGroupOffsets(group).partitionsToOffsetAndMetadata());
            if (committed.isEmpty()) return new GroupStats(group, topic, 0, 0, false);
            Map<TopicPartition, OffsetSpec> request = committed.keySet().stream()
                    .collect(Collectors.toMap(p -> p, p -> OffsetSpec.latest()));
            ListOffsetsResult result = client.listOffsets(request);
            long lag = 0;
            for (TopicPartition p : committed.keySet()) {
                long endOffset = get(result.partitionResult(p)).offset();
                long committedOffset = committed.get(p).offset();
                lag += Math.max(0, endOffset - committedOffset);
            }
            return new GroupStats(group, topic, committed.size(), lag, true);
        } catch (Exception e) {
            // Cluster unreachable, AdminClient failed to build, group never started, etc. — show "unknown"
            // rather than breaking the whole tab, and never let this bubble past the request that asked for it.
            admin = null; // rebuild next time, in case the cached client itself is the broken part
            return new GroupStats(group, topic, 0, -1, false);
        }
    }

    private static <T> T get(KafkaFuture<T> f) throws ExecutionException, InterruptedException, TimeoutException {
        return f.get(5, TimeUnit.SECONDS);
    }

    private double counter(String name) {
        var c = metrics.find(name).counter();
        return c == null ? 0 : c.count();
    }
}
