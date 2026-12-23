package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;
import org.apache.kafka.clients.admin.AdminClient;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.common.errors.TopicExistsException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;

/**
 * 11 Dec: the root cause of "Topic exiwave.message.created not present in metadata after 60000 ms" on
 * every publish. The MSK cluster runs with auto.create.topics.enable=false (infra/terraform/messaging.tf)
 * and nothing ever created the topics, so the producer waited 60s for a topic that doesn't exist.
 *
 * Creates any missing topic once the app is up: on its own daemon thread, after ApplicationReadyEvent,
 * every failure caught and logged - this can never block or fail startup (see the 10 Dec circuit-breaker
 * rollback note in KafkaConfig). Retries a few times in case MSK is still warming up. Topic settings
 * match the cluster defaults in messaging.tf: 12 partitions, replication factor 3 (min.insync.replicas=2).
 */
@Component
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class KafkaTopicInitializer {
    private static final Logger log = LoggerFactory.getLogger(KafkaTopicInitializer.class);
    private static final int PARTITIONS = 12;
    private static final int ATTEMPTS = 5;

    private final ExiWaveProperties props;

    public KafkaTopicInitializer(ExiWaveProperties props) { this.props = props; }

    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        Thread t = new Thread(this::ensureTopics, "kafka-topic-init");
        t.setDaemon(true);
        t.start();
    }

    void ensureTopics() {
        Set<String> wanted = new LinkedHashSet<>();
        if (props.kafka().topicMessageCreated() != null) wanted.add(props.kafka().topicMessageCreated());
        if (props.kafka().topicMessageReceipt() != null) wanted.add(props.kafka().topicMessageReceipt());
        // 23 Dec: retry topic per consumer group + one dead-letter topic (RetryOrDeadLetter).
        if (props.kafka().topicMessageCreated() != null) {
            for (String g : DeliveryTopics.GROUPS) wanted.add(DeliveryTopics.retry(props, g));
            wanted.add(DeliveryTopics.dlq(props));
        }
        if (wanted.isEmpty()) return;
        for (int attempt = 1; attempt <= ATTEMPTS; attempt++) {
            try (AdminClient admin = AdminClient.create(adminConfig())) {
                Set<String> existing = admin.listTopics().names().get(60, TimeUnit.SECONDS);
                List<NewTopic> missing = wanted.stream().filter(n -> !existing.contains(n))
                        .map(n -> new NewTopic(n, PARTITIONS, props.kafka().replication())).toList();
                if (missing.isEmpty()) {
                    log.info("Kafka topics present: {}", wanted);
                    return;
                }
                try {
                    admin.createTopics(missing).all().get(60, TimeUnit.SECONDS);
                } catch (ExecutionException e) {
                    if (!(e.getCause() instanceof TopicExistsException)) throw e;
                }
                log.info("Kafka topics created: {}", missing.stream().map(NewTopic::name).toList());
                return;
            } catch (Exception e) {
                Throwable cause = e instanceof ExecutionException && e.getCause() != null ? e.getCause() : e;
                log.warn("Kafka topic check/create failed (attempt {}/{}): {}: {}", attempt, ATTEMPTS,
                        cause.getClass().getSimpleName(), cause.getMessage());
                if (e instanceof InterruptedException) { Thread.currentThread().interrupt(); return; }
                try { Thread.sleep(30_000L * attempt); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); return; }
            }
        }
        log.error("Kafka topics could not be created after {} attempts - publishing will keep failing until they exist", ATTEMPTS);
    }

    private Map<String, Object> adminConfig() {
        Map<String, Object> cfg = new HashMap<>();
        cfg.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, props.kafka().bootstrapServers());
        cfg.put(AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG, 30_000);
        cfg.put(AdminClientConfig.DEFAULT_API_TIMEOUT_MS_CONFIG, 60_000);
        KafkaConfig.security(cfg, props);
        return cfg;
    }
}
