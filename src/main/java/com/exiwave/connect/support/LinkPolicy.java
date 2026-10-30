package com.exiwave.connect.support;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;

import java.net.IDN;
import java.net.URI;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Links an organization shows to customers (catalog URLs, images, checkout pages) must be https and point to a host
 * the organization has allow-listed (exact host or a sub-domain of it). Blocks javascript:, data:, intent:, http:,
 * credentials in URLs, IP literals and local names.
 */
public final class LinkPolicy {
    public static final int MAX_DOMAINS = 20;
    private static final Pattern HOST = Pattern.compile("^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$");
    private static final Pattern IPV4 = Pattern.compile("^\\d{1,3}(\\.\\d{1,3}){3}$");

    private LinkPolicy() {}

    /** Normalizes and validates an allow-list entry ("Shop.Example.com", "https://shop.example.com/x" → "shop.example.com"). */
    public static String normalizeDomain(String raw) {
        if (raw == null) throw invalid("Domain is empty.");
        String s = raw.trim().toLowerCase(Locale.ROOT);
        s = s.replaceFirst("^[a-z]+://", "");
        int cut = indexOfAny(s, "/?#:");
        if (cut >= 0) s = s.substring(0, cut);
        if (s.endsWith(".")) s = s.substring(0, s.length() - 1);
        try { s = IDN.toASCII(s); } catch (IllegalArgumentException e) { throw invalid("Not a valid domain: " + raw.trim()); }
        if (!HOST.matcher(s).matches() || IPV4.matcher(s).matches() || s.endsWith(".local") || s.endsWith(".internal") || s.endsWith(".localhost"))
            throw invalid("Not a public domain name: " + raw.trim());
        return s;
    }

    public static List<String> normalizeDomains(List<String> raw) {
        if (raw == null) return List.of();
        Set<String> out = new LinkedHashSet<>();
        for (String r : raw) if (r != null && !r.isBlank()) out.add(normalizeDomain(r));
        if (out.size() > MAX_DOMAINS) throw invalid("At most " + MAX_DOMAINS + " allowed domains.");
        return new ArrayList<>(out);
    }

    /** Returns the URL unchanged when it is safe to show; null/blank → null; otherwise CONNECT_URL_NOT_ALLOWED (400). */
    public static String requireAllowed(String url, List<String> allowedDomains, String field) {
        if (url == null || url.isBlank()) return null;
        String u = url.trim();
        if (u.length() > 500) throw invalid(field + " is longer than 500 characters.");
        URI uri;
        try { uri = new URI(u); } catch (Exception e) { throw invalid(field + " is not a valid URL."); }
        if (!"https".equalsIgnoreCase(uri.getScheme())) throw invalid(field + " must start with https://");
        if (uri.getRawUserInfo() != null) throw invalid(field + " must not contain a user name or password.");
        String host = uri.getHost();
        if (host == null) throw invalid(field + " has no host.");
        host = host.toLowerCase(Locale.ROOT);
        if (uri.getPort() != -1 && uri.getPort() != 443) throw invalid(field + " must use the standard https port.");
        for (String d : allowedDomains) if (host.equals(d) || host.endsWith("." + d)) return u;
        throw invalid(field + " points to " + host + ", which is not in this organization's allowed link domains (Settings).");
    }

    /** The URL when it is safe to show, otherwise null (for runtime checks that must not throw). */
    public static String allowedOrNull(String url, List<String> allowedDomains) {
        try { return requireAllowed(url, allowedDomains, "Link"); } catch (ApiException e) { return null; }
    }

    private static int indexOfAny(String s, String chars) {
        int best = -1;
        for (char c : chars.toCharArray()) { int i = s.indexOf(c); if (i >= 0 && (best < 0 || i < best)) best = i; }
        return best;
    }

    private static ApiException invalid(String message) { return new ApiException(ErrorCode.VALIDATION_FAILED, message); }
}
