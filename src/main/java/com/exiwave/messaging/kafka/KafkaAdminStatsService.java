package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;
import io.micrometer.core.instrument.MeterRegistry;
import org.apache.kafka.clients.admin.AdminClient;
import org.apache.kafka.clients.admin.ListOffsetsResult;
import org.apache.kafka.clients.admin.OffsetSpec;
import org.apache.kafka.common.KafkaFuture;
import org.apache.kafka.common.TopicPartition;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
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
 */
@Service
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class KafkaAdminStatsService {
    /** The three consumer groups scaffolded in MessageEventConsumers; kept in one place in case more are added. */
    public static final List<String> CONSUMER_GROUPS = List.of("realtime-fanout", "push-dispatch", "receipt-aggregator");

    private final AdminClient admin;
    private final ExiWaveProperties props;
    private final MeterRegistry metrics;

    public KafkaAdminStatsService(AdminClient admin, ExiWaveProperties props, MeterRegistry metrics) {
        this.admin = admin;
        this.props = props;
        this.metrics = metrics;
    }

    public record GroupStats(String group, String topic, int partitionCount, long lag, boolean hasCommittedOffsets) {}
    public record Stats(boolean enabled, double published, double consumedTotal, double publishFailed, List<GroupStats> groups) {}

    public Stats stats() {
        String topic = props.kafka().topicMessageCreated();
        List<GroupStats> groups = CONSUMER_GROUPS.stream().map(g -> groupLag(g, topic)).collect(Collectors.toList());
        double published = counter("exiwave.kafka.published");
        double publishFailed = counter("exiwave.kafka.publish_failed");
        double consumedTotal = CONSUMER_GROUPS.stream().mapToDouble(g -> counterTagged("exiwave.kafka.consumed", "group", g)).sum();
        return new Stats(true, published, consumedTotal, publishFailed, groups);
    }

    private GroupStats groupLag(String group, String topic) {
        try {
            Map<TopicPartition, org.apache.kafka.clients.consumer.OffsetAndMetadata> committed =
                    get(admin.listConsumerGroupOffsets(group).partitionsToOffsetAndMetadata());
            if (committed.isEmpty()) return new GroupStats(group, topic, 0, 0, false);
            Map<TopicPartition, OffsetSpec> request = committed.keySet().stream()
                    .collect(Collectors.toMap(p -> p, p -> OffsetSpec.latest()));
            ListOffsetsResult result = admin.listOffsets(request);
            long lag = 0;
            for (TopicPartition p : committed.keySet()) {
                long endOffset = get(result.partitionResult(p)).offset();
                long committedOffset = committed.get(p).offset();
                lag += Math.max(0, endOffset - committedOffset);
            }
            return new GroupStats(group, topic, committed.size(), lag, true);
        } catch (Exception e) {
            // Cluster unreachable, group never started, etc. — show "unknown" rather than breaking the whole tab.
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

    private double counterTagged(String name, String tagKey, String tagValue) {
        var c = metrics.find(name).tag(tagKey, tagValue).counter();
        return c == null ? 0 : c.count();
    }
}
