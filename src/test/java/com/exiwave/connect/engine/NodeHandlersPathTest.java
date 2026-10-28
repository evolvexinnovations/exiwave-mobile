package com.exiwave.connect.engine;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class NodeHandlersPathTest {
    @Test void placeholderValuesCannotChangePathStructure() {
        Map<String, Object> ctx = Map.of("input", Map.of("id", "../../admin?x=1#y", "n", 42.0));
        assertThat(NodeHandlers.encodePath("/applications/{{input.id}}/n/{{input.n}}", ctx))
                .isEqualTo("/applications/..%2F..%2Fadmin%3Fx%3D1%23y/n/42.0");
    }

    @Test void masksRecipients() {
        assertThat(NodeHandlers.mask("ravi@example.org")).isEqualTo("r***@example.org");
        assertThat(NodeHandlers.mask("+919876543210")).isEqualTo("••••3210");
    }

    @Test void keyValueConfigAcceptsBothShapes() {
        assertThat(NodeHandlers.pairs(java.util.List.of(Map.of("key", "a", "value", "1"), Map.of("key", " ", "value", "x")))).containsOnlyKeys("a");
        assertThat(NodeHandlers.pairs(Map.of("b", "2"))).containsEntry("b", "2");
    }
}
