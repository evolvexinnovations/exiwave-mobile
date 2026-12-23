package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;
import org.apache.kafka.clients.CommonClientConfigs;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.common.config.SaslConfigs;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.core.DefaultKafkaProducerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.core.ProducerFactory;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.springframework.kafka.annotation.EnableKafka;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.DefaultKafkaConsumerFactory;

import java.util.HashMap;
import java.util.Map;

/**
 * Explicit Kafka config under {@code exiwave.kafka.*} (not Spring Boot's {@code spring.kafka.*}
 * autoconfiguration), kept off entirely unless {@code exiwave.kafka.enabled=true} — the app works
 * fully on the existing DB-driven delivery path without this. IAM SASL auth to Amazon MSK: the ECS
 * task role authenticates, so there's no Kafka secret to store or rotate (see infra/terraform/messaging.tf).
 *
 * 10 Dec: an AdminClient bean used to live here too (for the super-admin Kafka stats tab). Moved to be
 * built lazily inside KafkaAdminStatsService instead, on first real use, not as a Spring @Bean - creating
 * an AdminClient validates/parses {@code bootstrap.servers} synchronously and can throw right there, which
 * as a @Bean method would fail the WHOLE application context on startup (this is the prime suspect for the
 * 10 Dec circuit-breaker rollback). A stats page misbehaving must never be able to take the backend down.
 */
@Configuration
@EnableKafka
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class KafkaConfig {

    @Bean
    public ProducerFactory<String, String> exiwaveKafkaProducerFactory(ExiWaveProperties props) {
        Map<String, Object> cfg = new HashMap<>();
        cfg.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, props.kafka().bootstrapServers());
        cfg.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, "org.apache.kafka.common.serialization.StringSerializer");
        cfg.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, "org.apache.kafka.common.serialization.StringSerializer");
        // Guaranteed-delivery knobs: wait for all in-sync replicas, retry indefinitely, never reorder/duplicate on retry.
        cfg.put(ProducerConfig.ACKS_CONFIG, "all");
        cfg.put(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, true);
        cfg.put(ProducerConfig.MAX_IN_FLIGHT_REQUESTS_PER_CONNECTION, 5);
        // 11 Dec: never wait long for the cluster - send() blocks up to max.block.ms for metadata (default 60 s,
        // which is what slowed message delivery). The event path is additive; a late event is worth nothing.
        cfg.put(ProducerConfig.MAX_BLOCK_MS_CONFIG, 3_000);
        cfg.put(ProducerConfig.REQUEST_TIMEOUT_MS_CONFIG, 10_000);
        cfg.put(ProducerConfig.DELIVERY_TIMEOUT_MS_CONFIG, 30_000);
        // 23 Dec: retries spelled out (idempotence makes them safe: no duplicates, no reordering within a partition).
        // Inside delivery.timeout.ms the producer retries without limit, 100 ms → 1 s apart; after that the record
        // fails back to the outbox relay, which keeps the row and tries again later (MessageOutboxRelay).
        cfg.put(ProducerConfig.RETRIES_CONFIG, Integer.MAX_VALUE);
        cfg.put(ProducerConfig.RETRY_BACKOFF_MS_CONFIG, 100);
        cfg.put("retry.backoff.max.ms", 1_000);
        security(cfg, props);
        return new DefaultKafkaProducerFactory<>(cfg);
    }

    @Bean
    public KafkaTemplate<String, String> exiwaveKafkaTemplate(ProducerFactory<String, String> exiwaveKafkaProducerFactory) {
        return new KafkaTemplate<>(exiwaveKafkaProducerFactory);
    }

    /**
     * One shared consumer factory; each {@code @KafkaListener}'s own {@code groupId} (set per method, see
     * MessageEventConsumers) is what actually makes realtime-fanout / push-dispatch (and their -retry groups)
     * independent consumer groups — Kafka fans the same topic out to each group separately.
     */
    @Bean
    public ConsumerFactory<String, String> exiwaveKafkaConsumerFactory(ExiWaveProperties props) {
        Map<String, Object> cfg = new HashMap<>();
        cfg.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, props.kafka().bootstrapServers());
        cfg.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, "org.apache.kafka.common.serialization.StringDeserializer");
        cfg.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, "org.apache.kafka.common.serialization.StringDeserializer");
        // Only commit an offset once the listener method returns without throwing (default ack mode) — a
        // crashed/restarted consumer instance replays from its last committed offset, nothing is skipped.
        cfg.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);
        cfg.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
        security(cfg, props);
        return new DefaultKafkaConsumerFactory<>(cfg);
    }

    /**
     * 23 Dec: offsets are committed by the listener itself ({@code Acknowledgment.acknowledge()}), only after its
     * database write / socket emit succeeded (MessageEventConsumers). A failure is retried twice in place, then
     * handed to {@link RetryOrDeadLetter}: retry topic with backoff, then the dead-letter topic, then (if even that
     * can't be written) the kafka_dead_letter table. The offset moves on only once one of those has the record.
     */
    @Bean
    public ConcurrentKafkaListenerContainerFactory<String, String> exiwaveKafkaListenerContainerFactory(
            ConsumerFactory<String, String> exiwaveKafkaConsumerFactory, RetryOrDeadLetter recoverer) {
        return listenerFactory(exiwaveKafkaConsumerFactory, recoverer);
    }

    /** Retry topics: one record per poll, because a record may wait out its backoff (up to 60 s) before running. */
    @Bean
    public ConcurrentKafkaListenerContainerFactory<String, String> exiwaveKafkaRetryContainerFactory(
            ExiWaveProperties props, RetryOrDeadLetter recoverer) {
        Map<String, Object> cfg = new HashMap<>(exiwaveKafkaConsumerFactory(props).getConfigurationProperties());
        cfg.put(ConsumerConfig.MAX_POLL_RECORDS_CONFIG, 1);
        return listenerFactory(new DefaultKafkaConsumerFactory<>(cfg), recoverer);
    }

    static ConcurrentKafkaListenerContainerFactory<String, String> listenerFactory(ConsumerFactory<String, String> cf, RetryOrDeadLetter recoverer) {
        ConcurrentKafkaListenerContainerFactory<String, String> factory = new ConcurrentKafkaListenerContainerFactory<>();
        factory.setConsumerFactory(cf);
        factory.getContainerProperties().setAckMode(org.springframework.kafka.listener.ContainerProperties.AckMode.MANUAL_IMMEDIATE);
        org.springframework.kafka.listener.DefaultErrorHandler handler = new org.springframework.kafka.listener.DefaultErrorHandler(
                recoverer, new org.springframework.util.backoff.FixedBackOff(500L, 2L));
        handler.addNotRetryableExceptions(MessageEvent.InvalidEventException.class);
        handler.setAckAfterHandle(true); // commit only after the recoverer has put the record somewhere safe
        factory.setCommonErrorHandler(handler);
        return factory;
    }

    /** IAM SASL on MSK (default), or plaintext for a local broker / the embedded test broker. */
    static void security(Map<String, Object> cfg, ExiWaveProperties props) {
        if (props.kafka().plaintext()) {
            cfg.put(CommonClientConfigs.SECURITY_PROTOCOL_CONFIG, "PLAINTEXT");
            return;
        }
        iamSasl(cfg);
    }

    /** IAM SASL — the ECS task role authenticates; least-privilege per-topic/group IAM policy is in messaging.tf.
     * 10 Dec (publish-failure investigation): also force resolving every broker IP behind the bootstrap
     * hostnames, not just the first one DNS round-robin happens to hand back - MSK's bootstrap endpoint is
     * a DNS name backed by all brokers, and the default ("resolve_canonical_bootstrap_servers_only" off,
     * plain java default) can leave the client stuck retrying one unreachable IP instead of trying the
     * others, which looks identical to a total network block ("Topic ... not present in metadata"). Free to
     * add, can't make things worse, and is AWS's own standard recommendation for MSK clients. */
    static void iamSasl(Map<String, Object> cfg) {
        cfg.put(CommonClientConfigs.SECURITY_PROTOCOL_CONFIG, "SASL_SSL");
        cfg.put(SaslConfigs.SASL_MECHANISM, "AWS_MSK_IAM");
        cfg.put(SaslConfigs.SASL_JAAS_CONFIG, "software.amazon.msk.auth.iam.IAMLoginModule required;");
        cfg.put(SaslConfigs.SASL_CLIENT_CALLBACK_HANDLER_CLASS, "software.amazon.msk.auth.iam.IAMClientCallbackHandler");
        cfg.put(CommonClientConfigs.CLIENT_DNS_LOOKUP_CONFIG, "use_all_dns_ips");
    }
}
