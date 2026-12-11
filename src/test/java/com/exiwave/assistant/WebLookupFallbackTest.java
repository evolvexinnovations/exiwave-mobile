package com.exiwave.assistant;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** 11 Dec (owner): Exi's search said "didn't respond" when Google actually refused; now it says why. */
class WebLookupFallbackTest {
    @Test
    void googleRefusalsAreExplained() {
        assertThat(WebLookup.googleError(403)).contains("refused access");
        assertThat(WebLookup.googleError(429)).contains("limit");
        assertThat(WebLookup.googleError(400)).contains("set up");
        assertThat(WebLookup.googleError(500)).contains("HTTP 500");
    }

    @Test
    void notConfiguredSaysSo() {
        WebLookup w = new WebLookup("", "", "", new ObjectMapper());
        assertThat(w.searchConfigured()).isFalse();
        assertThat(w.search("gold rate today").get("error")).isEqualTo("Web search isn't configured on this server yet.");
        assertThat(new WebLookup("", "key-only", "", new ObjectMapper()).searchConfigured()).isFalse();
    }
}
