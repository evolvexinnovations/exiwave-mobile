package com.exiwave.identity;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.google.i18n.phonenumbers.NumberParseException;
import com.google.i18n.phonenumbers.PhoneNumberUtil;
import com.google.i18n.phonenumbers.Phonenumber;
import org.springframework.stereotype.Component;

/**
 * Normalises phone numbers to E.164 and derives the server-side identifier
 * {@code HMAC-SHA256(pepper, e164)}. The pepper keeps the small phone-number space from being
 * brute-forced offline if the user table leaks. The raw number is never persisted.
 */
@Component
public class PhoneNumbers {
    private final PhoneNumberUtil util = PhoneNumberUtil.getInstance();
    private final String pepper;

    public PhoneNumbers(ExiWaveProperties props) {
        this.pepper = props.security().hashPepper();
    }

    public record Normalized(String e164, String region) {}

    public Normalized normalize(String raw) {
        if (raw == null || raw.isBlank() || raw.length() > 24) {
            throw ApiException.badRequest("Enter a valid phone number in international format.");
        }
        try {
            Phonenumber.PhoneNumber n = util.parse(raw.trim(), null);
            if (!util.isValidNumber(n)) throw ApiException.badRequest("Enter a valid phone number in international format.");
            String region = util.getRegionCodeForNumber(n);
            return new Normalized(util.format(n, PhoneNumberUtil.PhoneNumberFormat.E164), region);
        } catch (NumberParseException e) {
            throw ApiException.badRequest("Enter a valid phone number in international format.");
        }
    }

    /**
     * Account identifier: HMAC(pepper, "sha256:" + SHA-256(e164)). Deliberately the same derivation as
     * discovery, so a device that only knows SHA-256(e164) of an address-book entry can be matched.
     */
    public String hash(String e164) {
        return hashFromClientDigest(Hashing.sha256Hex(e164));
    }

    /** For contact discovery: clients submit SHA-256(e164); the server re-keys with the pepper. */
    public String hashFromClientDigest(String sha256Hex) {
        return Hashing.hmacSha256Hex(pepper, "sha256:" + sha256Hex.toLowerCase());
    }

}
