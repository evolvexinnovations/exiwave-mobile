package com.exiwave.transfer;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

/**
 * Large status videos (TC-151): S3 when {@code exiwave.transfer.large.bucket} (EXIWAVE_TRANSFER_BUCKET)
 * is set, otherwise off (relay only — the app then compresses videos to the relay limit as before).
 */
@Configuration
public class LargeObjectStoreConfig {
    private static final Logger log = LoggerFactory.getLogger(LargeObjectStoreConfig.class);

    @Bean
    public LargeObjectStore largeObjectStore(@Value("${exiwave.transfer.large.bucket:}") String bucket,
                                             @Value("${exiwave.transfer.large.part-size:8388608}") long partSize,
                                             @Value("${exiwave.transfer.large.max-bytes:209715200}") long maxBytes) {
        if (bucket == null || bucket.isBlank()) {
            log.info("large transfers: off (no bucket configured) — status videos stay within the relay limit");
            return LargeObjectStore.DISABLED;
        }
        // S3 multipart: every part but the last must be at least 5 MiB.
        long part = Math.max(5L * 1024 * 1024, partSize);
        log.info("large transfers: S3 bucket configured, max {} bytes, parts of {} bytes", maxBytes, part);
        return new S3LargeObjectStore(S3Client.create(), S3Presigner.create(), bucket.trim(), part, maxBytes);
    }
}
