package com.exiwave.transfer;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class TransferSanitizeTest {
    @Test
    void stripsPathsAndControlChars() {
        assertThat(TransferService.sanitize("../../etc/passwd")).isEqualTo("passwd");
        assertThat(TransferService.sanitize("C:\\Users\\x\\photo.jpg")).isEqualTo("photo.jpg");
        assertThat(TransferService.sanitize("..hidden")).isEqualTo("hidden");
        assertThat(TransferService.sanitize("re\u0000port\n.pdf")).isEqualTo("report.pdf");
        assertThat(TransferService.sanitize("   ")).isEqualTo("file");
        assertThat(TransferService.sanitize("a".repeat(300) + ".bin")).hasSize(255);
    }
}
