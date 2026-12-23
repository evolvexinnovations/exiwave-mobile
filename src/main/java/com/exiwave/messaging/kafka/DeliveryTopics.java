package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;

import java.util.List;

/**
 * Topic names for the delivery event path (23 Dec). Each consumer group has its own retry topic, so a record that
 * failed in push-dispatch is retried only by push-dispatch; one shared dead-letter topic holds what gave up
 * (header {@code exiwave-group} says whose).
 */
public final class DeliveryTopics {
    public static final String PUSH_DISPATCH = "push-dispatch";
    public static final String REALTIME_FANOUT = "realtime-fanout";
    public static final List<String> GROUPS = List.of(PUSH_DISPATCH, REALTIME_FANOUT);

    public static final String H_ATTEMPT = "exiwave-retry-attempt";
    public static final String H_NOT_BEFORE = "exiwave-retry-not-before";
    public static final String H_GROUP = "exiwave-group";
    public static final String H_ERROR = "exiwave-error";
    public static final String H_ORIGINAL_TOPIC = "exiwave-original-topic";

    private DeliveryTopics() {}

    public static String main(ExiWaveProperties props) { return props.kafka().topicMessageCreated(); }
    public static String retry(ExiWaveProperties props, String group) { return main(props) + "." + group + ".retry"; }
    public static String dlq(ExiWaveProperties props) { return main(props) + ".dlq"; }

    /** "push-dispatch-retry" (the retry listener's group id) → "push-dispatch". */
    public static String baseGroup(String groupId) {
        if (groupId == null) return "unknown";
        return groupId.endsWith("-retry") ? groupId.substring(0, groupId.length() - "-retry".length()) : groupId;
    }
}
