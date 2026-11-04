package com.exiwave.connect.trust;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

/**
 * Business trust and plans ({@code exiwave.connect.trust.*}).
 *
 * @param enforce          a business needs an active category tick and a paid plan before its workflows can be published or answer
 *                         chats, and ticks can only come from a reviewed request. Must stay {@code true} in production;
 *                         {@code false} only for tests that exercise other features.
 * @param monthlyPaise     starting price of the monthly verification (tick) subscription in paise (₹499 = 49900); after the first
 *                         start-up Admin → Pricing owns it ({@code connect_price})
 * @param yearlyPaise      starting price of the yearly verification subscription in paise (likewise)
 * @param graceDays        days after a paid period ends during which the tick stays and workflows keep answering
 * @param currency         ISO currency of the prices
 * @param tickValidDays    how long an approved tick lasts before it must be renewed
 * @param reportThreshold  distinct customer reports within {@code reportWindow} that put a business on hold automatically
 * @param razorpay         payment gateway credentials (Secrets Manager in production)
 * @param selfRegistration anyone signed in may register their business (organization) in the console; nothing goes live
 *                         before verification and a plan either way
 * @param maxSelfRegistered organizations one person may register themselves
 */
@ConfigurationProperties(prefix = "exiwave.connect.trust")
public record TrustProperties(Boolean enforce, Long monthlyPaise, Long yearlyPaise, String currency, Integer tickValidDays,
                              Integer reportThreshold, Duration reportWindow, Razorpay razorpay, Boolean selfRegistration, Integer maxSelfRegistered,
                              Integer graceDays) {
    public TrustProperties {
        if (enforce == null) enforce = true;
        if (monthlyPaise == null) monthlyPaise = 49_900L;
        if (yearlyPaise == null) yearlyPaise = 598_800L;
        if (currency == null || currency.isBlank()) currency = "INR";
        if (tickValidDays == null) tickValidDays = 365;
        if (reportThreshold == null) reportThreshold = 5;
        if (reportWindow == null) reportWindow = Duration.ofDays(7);
        if (razorpay == null) razorpay = new Razorpay(null, null, null, null);
        if (selfRegistration == null) selfRegistration = true;
        if (maxSelfRegistered == null) maxSelfRegistered = 3;
        if (graceDays == null || graceDays < 0) graceDays = 3;
    }

    public boolean enforced() { return Boolean.TRUE.equals(enforce); }

    public record Razorpay(String keyId, String keySecret, String webhookSecret, String baseUrl) {
        public Razorpay {
            if (baseUrl == null || baseUrl.isBlank()) baseUrl = "https://api.razorpay.com";
        }
        public boolean configured() { return notBlank(keyId) && notBlank(keySecret); }
        private static boolean notBlank(String s) { return s != null && !s.isBlank(); }
    }
}
