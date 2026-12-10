package com.exiwave.official;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

/** See OfficialMediaStore. Off (null bucket) when EXIWAVE_APP_BUCKET isn't set, e.g. app hosting disabled. */
@Configuration
public class OfficialMediaConfig {
    private static final Logger log = LoggerFactory.getLogger(OfficialMediaConfig.class);

    @Bean
    public OfficialMediaStore officialMediaStore(@Value("${exiwave.app.bucket:}") String bucket,
                                                  @Value("${exiwave.app.public-url:}") String publicUrl) {
        if (bucket == null || bucket.isBlank() || publicUrl == null || publicUrl.isBlank()) {
            log.info("official announcement media: off (app bucket/public URL not configured) - announcements stay text-only");
            return new OfficialMediaStore(null, null, null, null);
        }
        log.info("official announcement media: on, bucket={}", bucket);
        return new OfficialMediaStore(S3Client.create(), S3Presigner.create(), bucket.trim(), publicUrl.trim());
    }
}
