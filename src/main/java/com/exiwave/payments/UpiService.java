package com.exiwave.payments;

import com.exiwave.common.error.ApiException;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * UPI Scan & Pay is an external-app handoff. The server only validates a scanned {@code upi://pay}
 * URI's format so the client can display payee and amount for review before launching the user's
 * chosen UPI app. Nothing is stored, no PIN/OTP/credential is ever requested, and no payment status
 * is asserted — the selected payment app completes (or not) the payment on its own.
 */
@Service
public class UpiService {
    private static final Pattern VPA = Pattern.compile("^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9]{1,64}$");
    private static final Pattern AMOUNT = Pattern.compile("^\\d{1,7}(\\.\\d{1,2})?$");

    public record ParsedUpi(String payeeVpa, String payeeName, BigDecimal amount, String currency, String transactionNote, String transactionRef,
                            String merchantCode, boolean amountFixed, String normalizedUri, String handoffNote) {}

    public ParsedUpi parse(String raw) {
        if (raw == null || raw.length() > 2048) throw ApiException.badRequest("Invalid UPI QR code.");
        URI uri;
        try { uri = URI.create(raw.trim()); } catch (IllegalArgumentException e) { throw ApiException.badRequest("Invalid UPI QR code."); }
        if (uri.getScheme() == null || !uri.getScheme().equalsIgnoreCase("upi") || !"pay".equalsIgnoreCase(uri.getAuthority())) {
            throw ApiException.badRequest("Only upi://pay QR codes are supported.");
        }
        Map<String, String> q = query(uri.getRawQuery());
        String pa = q.get("pa");
        if (pa == null || !VPA.matcher(pa).matches()) throw ApiException.badRequest("The QR code has no valid payee address.");
        String am = q.get("am");
        BigDecimal amount = null;
        if (am != null && !am.isBlank()) {
            if (!AMOUNT.matcher(am).matches()) throw ApiException.badRequest("The QR code has an invalid amount.");
            amount = new BigDecimal(am);
            if (amount.signum() <= 0) throw ApiException.badRequest("The QR code has an invalid amount.");
        }
        String cu = q.getOrDefault("cu", "INR").toUpperCase(Locale.ROOT);
        if (!cu.equals("INR")) throw ApiException.badRequest("Only INR payments are supported.");
        StringBuilder normalized = new StringBuilder("upi://pay?pa=").append(enc(pa));
        for (String k : new String[]{"pn", "am", "cu", "tn", "tr", "mc", "tid", "url"}) {
            if (q.containsKey(k) && !q.get(k).isBlank()) normalized.append('&').append(k).append('=').append(enc(q.get(k)));
        }
        return new ParsedUpi(pa, trunc(q.get("pn"), 100), amount, cu, trunc(q.get("tn"), 100), trunc(q.get("tr"), 64), trunc(q.get("mc"), 16),
                amount != null, normalized.toString(),
                "Launch this URI with the user's chosen UPI app. The app authenticates and completes the payment; ExiWave does not know the outcome.");
    }

    private static Map<String, String> query(String rawQuery) {
        Map<String, String> out = new LinkedHashMap<>();
        if (rawQuery == null) return out;
        for (String part : rawQuery.split("&")) {
            int i = part.indexOf('=');
            if (i <= 0) continue;
            out.putIfAbsent(URLDecoder.decode(part.substring(0, i), StandardCharsets.UTF_8).toLowerCase(Locale.ROOT),
                    URLDecoder.decode(part.substring(i + 1), StandardCharsets.UTF_8));
        }
        return out;
    }

    private static String enc(String s) { return java.net.URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20"); }
    private static String trunc(String s, int n) { return s == null ? null : s.length() > n ? s.substring(0, n) : s; }
}
