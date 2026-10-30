package com.exiwave.connect.conversation;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class BusinessChatInboundTest {
    @Test
    void aTapCarriesTheOptionIdAndToken() {
        var in = BusinessChatRuntime.inbound(Map.of("kind", "bselect", "text", "Shop", "bselect", Map.of("id", "shop", "token", "t_1")));
        assertThat(in.choice()).isEqualTo("shop");
        assertThat(in.token()).isEqualTo("t_1");
        assertThat(in.text()).isNull();
    }

    @Test
    void typedTextIsTrimmedAndCapped() {
        assertThat(BusinessChatRuntime.inbound(Map.of("text", "  hi  ")).text()).isEqualTo("hi");
        assertThat(BusinessChatRuntime.inbound(Map.of("text", "x".repeat(5000))).text()).hasSize(BusinessChatRuntime.MAX_INBOUND_TEXT);
    }

    @Test
    void emptyMessagesAttachmentsAndOversizedIdsAreNotInput() {
        assertThat(BusinessChatRuntime.inbound(Map.of("text", "   "))).isNull();
        assertThat(BusinessChatRuntime.inbound(Map.of("text", "photo", "transferId", "abc"))).isNull();
        assertThat(BusinessChatRuntime.inbound(Map.of("kind", "bselect", "bselect", Map.of("id", "x".repeat(65))))).isNull();
        assertThat(BusinessChatRuntime.inbound(Map.of("kind", "bselect"))).isNull();
    }
}
