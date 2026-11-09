package com.exiwave.connect.messaging;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** The opt-in words a customer types in a business chat. Anything else must stay ordinary chat text. */
class BusinessMessagingCommandTest {

    @Test
    void allowWords_inAnyCaseOrPunctuation() {
        assertThat(BusinessMessaging.command("ALLOW UPDATES")).isEqualTo("ALLOW");
        assertThat(BusinessMessaging.command("  allow   updates! ")).isEqualTo("ALLOW");
        assertThat(BusinessMessaging.command("Start updates")).isEqualTo("ALLOW");
        assertThat(BusinessMessaging.command("updates on.")).isEqualTo("ALLOW");
    }

    @Test
    void stopWords_inAnyCaseOrPunctuation() {
        assertThat(BusinessMessaging.command("STOP UPDATES")).isEqualTo("STOP");
        assertThat(BusinessMessaging.command("stop-updates")).isEqualTo("STOP");
        assertThat(BusinessMessaging.command("Updates off")).isEqualTo("STOP");
        assertThat(BusinessMessaging.command("unsubscribe")).isEqualTo("STOP");
    }

    @Test
    void ordinaryText_isNotACommand() {
        assertThat(BusinessMessaging.command(null)).isNull();
        assertThat(BusinessMessaging.command("")).isNull();
        assertThat(BusinessMessaging.command("stop")).isNull();
        assertThat(BusinessMessaging.command("please stop updates now")).isNull();
        assertThat(BusinessMessaging.command("allow")).isNull();
        assertThat(BusinessMessaging.command("updates")).isNull();
        assertThat(BusinessMessaging.command("Hi, where is my order?")).isNull();
    }
}
