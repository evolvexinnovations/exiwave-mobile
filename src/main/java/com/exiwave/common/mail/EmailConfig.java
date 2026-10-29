package com.exiwave.common.mail;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.services.sesv2.SesV2Client;
import software.amazon.awssdk.services.sesv2.model.*;

import java.util.ArrayDeque;
import java.util.Deque;

/**
 * Transactional email. {@code exiwave.mail.provider}:
 *  - {@code ses}: Amazon SES (region/credentials from the default chain, e.g. the ECS task role); the
 *    {@code exiwave.mail.from} address/domain must be verified in SES.
 *  - {@code log-metadata}: dev only, logs that a mail was requested (never the body, codes or full address).
 *  - {@code memory}: tests; keeps the last messages in memory.
 *  - {@code none} (default): not configured, features that need email report it as unavailable.
 */
@Configuration
public class EmailConfig {
    private static final Logger log = LoggerFactory.getLogger(EmailConfig.class);

    @Bean
    public EmailSender emailSender(@Value("${exiwave.mail.provider:none}") String provider, @Value("${exiwave.mail.from:ExiWave <no-reply@exiwave.org>}") String from) {
        return switch (provider == null ? "none" : provider.trim()) {
            case "ses" -> new SesEmailSender(SesV2Client.create(), from);
            case "log-metadata" -> new EmailSender() {
                public boolean send(String to, String subject, String body) {
                    log.info("mail(dev) requested to domain={} subject-length={}", to.substring(to.indexOf('@') + 1), subject.length());
                    return true;
                }
                public String name() { return "log-metadata"; }
            };
            case "memory" -> new MemoryEmailSender();
            case "none" -> new EmailSender() {
                public boolean send(String to, String subject, String body) { return false; }
                public boolean available() { return false; }
                public String name() { return "none"; }
            };
            default -> throw new IllegalStateException("Unknown mail provider: " + provider);
        };
    }

    /** Tests only: the messages "sent", newest last. */
    public static class MemoryEmailSender implements EmailSender {
        public record Sent(String to, String subject, String body) {}
        private final Deque<Sent> sent = new ArrayDeque<>();
        public synchronized boolean send(String to, String subject, String body) {
            sent.addLast(new Sent(to, subject, body));
            while (sent.size() > 50) sent.removeFirst();
            return true;
        }
        public synchronized Sent last() { return sent.peekLast(); }
        public String name() { return "memory"; }
    }

    static class SesEmailSender implements EmailSender {
        private final SesV2Client ses;
        private final String from;
        SesEmailSender(SesV2Client ses, String from) { this.ses = ses; this.from = from; }

        public boolean send(String to, String subject, String body) {
            try {
                ses.sendEmail(SendEmailRequest.builder()
                        .fromEmailAddress(from)
                        .destination(Destination.builder().toAddresses(to).build())
                        .content(EmailContent.builder().simple(Message.builder()
                                .subject(Content.builder().data(subject).charset("UTF-8").build())
                                .body(Body.builder().text(Content.builder().data(body).charset("UTF-8").build()).build())
                                .build()).build())
                        .build());
                return true;
            } catch (Exception e) {
                log.warn("SES send failed: {}", e.getClass().getSimpleName());
                return false;
            }
        }
        public String name() { return "ses"; }
    }
}
