package com.exiwave.identity.sms;

/**
 * Port for one-time-code delivery. Implementations must never log the code.
 * Production adapters (e.g. AWS SNS, Twilio, MSG91) are added behind this interface and selected
 * with {@code exiwave.sms.provider}; credentials come from Secrets Manager.
 */
public interface SmsProvider {
    /** @return false if the provider refused or is not configured. Never throws for provider errors. */
    boolean sendOtp(String e164, String code);
    String name();
}
