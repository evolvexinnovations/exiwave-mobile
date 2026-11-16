package com.exiwave.identity;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class DeviceNamesTest {
    @Test
    void desktopBrowsers() {
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"))
                .isEqualTo("Chrome on Windows");
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70"))
                .isEqualTo("Edge on Windows");
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"))
                .isEqualTo("Safari on Mac");
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0")).isEqualTo("Firefox on Linux");
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0"))
                .isEqualTo("Opera on Windows");
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"))
                .isEqualTo("Chrome on ChromeOS");
        assertThat(DeviceNames.fromUserAgent("Opera/9.80 (Windows NT 6.1) Presto/2.12.388 Version/12.16")).isEqualTo("Opera on Windows");
    }

    @Test
    void mobileBrowsers() {
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"))
                .isEqualTo("Safari on iPhone");
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1"))
                .isEqualTo("Chrome on iPad");
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15"))
                .isEqualTo("Firefox on iPhone");
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (iPod touch; CPU iPhone OS 12_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.0 Mobile/15E148 Safari/604.1"))
                .isEqualTo("Safari on iPhone");
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36"))
                .isEqualTo("Samsung Internet on Android");
        assertThat(DeviceNames.fromUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"))
                .isEqualTo("Chrome on Android");
    }

    @Test
    void unknownPartsAndBlanks() {
        assertThat(DeviceNames.fromUserAgent(null)).isNull();
        assertThat(DeviceNames.fromUserAgent("  ")).isNull();
        assertThat(DeviceNames.fromUserAgent("curl/8.4.0")).isNull();
        assertThat(DeviceNames.fromUserAgent("SomeBot (Windows NT 10.0)")).isEqualTo("Browser on Windows");
        assertThat(DeviceNames.fromUserAgent("Firefox/133.0")).isEqualTo("Firefox");
    }

    @Test
    void neverLongerThan80() {
        assertThat(DeviceNames.fromUserAgent("Samsung Internet SamsungBrowser Android " + "x".repeat(600))).hasSizeLessThanOrEqualTo(80);
    }
}
