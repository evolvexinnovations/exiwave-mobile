package com.exiwave.circles.verification;

import com.exiwave.circles.verification.VerificationPolicy.Sector;

import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Which email addresses prove that someone works for an organization in a given sector.
 * Personal / free mailboxes (Gmail, Yahoo, Outlook, …) and throwaway services never count.
 * Government communities need a government domain (gov.in, nic.in, *.gov, …); education communities an
 * academic one (*.edu, *.ac.in, *.edu.in, …); jobs and business communities any organization domain.
 */
public final class WorkEmailPolicy {
    private WorkEmailPolicy() {}

    private static final Pattern EMAIL = Pattern.compile("^[a-z0-9._%+'-]{1,64}@([a-z0-9-]{1,63}\\.)+[a-z]{2,24}$");

    static final Set<String> FREE = Set.of(
            "gmail.com", "googlemail.com", "ymail.com", "rocketmail.com", "aol.com", "icloud.com", "me.com", "mac.com",
            "msn.com", "protonmail.com", "protonmail.ch", "proton.me", "pm.me", "zoho.com", "zohomail.com", "zohomail.in",
            "gmx.com", "gmx.net", "gmx.de", "mail.com", "yandex.com", "yandex.ru", "rediffmail.com", "rediff.com", "tutanota.com",
            "tuta.io", "fastmail.com", "hey.com", "inbox.com", "lycos.com", "qq.com", "163.com", "126.com", "sina.com", "naver.com",
            "mail.ru", "duck.com", "hushmail.com", "aim.com", "email.com", "usa.com", "web.de", "libero.it", "orange.fr",
            // disposable
            "mailinator.com", "guerrillamail.com", "10minutemail.com", "temp-mail.org", "tempmail.com", "yopmail.com",
            "trashmail.com", "sharklasers.com", "getnada.com", "dispostable.com", "maildrop.cc", "throwawaymail.com");
    /** Country variants: yahoo.co.in, hotmail.fr, outlook.in, live.co.uk, … */
    private static final Pattern FREE_FAMILY = Pattern.compile("^(yahoo|hotmail|outlook|live|windowslive|aol|gmx|yandex)\\.[a-z.]{2,8}$");
    private static final Pattern GOVERNMENT = Pattern.compile("(^|\\.)(gov|nic|mil|govt|gouv|gob|go)\\.[a-z]{2}$|(^|\\.)(gov|mil)$");
    private static final Pattern EDUCATION = Pattern.compile("(^|\\.)(edu|ac|res|sch)\\.[a-z]{2}$|(^|\\.)edu$");

    public enum Problem { INVALID, PERSONAL_MAILBOX, NOT_GOVERNMENT, NOT_EDUCATION }

    public static String normalize(String email) { return email == null ? "" : email.trim().toLowerCase(Locale.ROOT); }

    public static String domain(String normalized) { int i = normalized.lastIndexOf('@'); return i < 0 ? "" : normalized.substring(i + 1); }

    public static boolean isPersonal(String domain) { return FREE.contains(domain) || FREE_FAMILY.matcher(domain).matches(); }

    /** Empty = acceptable for that sector. */
    public static Optional<Problem> check(String email, Sector sector) {
        String e = normalize(email);
        if (!EMAIL.matcher(e).matches()) return Optional.of(Problem.INVALID);
        String d = domain(e);
        if (isPersonal(d)) return Optional.of(Problem.PERSONAL_MAILBOX);
        if (sector == Sector.GOVERNMENT && !GOVERNMENT.matcher(d).find()) return Optional.of(Problem.NOT_GOVERNMENT);
        if (sector == Sector.EDUCATION && !EDUCATION.matcher(d).find()) return Optional.of(Problem.NOT_EDUCATION);
        return Optional.empty();
    }

    public static String message(Problem p) {
        return switch (p) {
            case INVALID -> "Enter a valid email address.";
            case PERSONAL_MAILBOX -> "Use your official work email. Personal addresses like Gmail, Yahoo or Outlook can't verify an organization.";
            case NOT_GOVERNMENT -> "Government communities need an official government email (for example name@department.gov.in or name@nic.in).";
            case NOT_EDUCATION -> "Education communities need an official institution email (for example name@college.ac.in or name@university.edu).";
        };
    }

    /** Keyed hash of a normalized address (the address itself is never stored). */
    public static String keyed(String pepper, String normalized) {
        return com.exiwave.common.crypto.Hashing.hmacSha256Hex(pepper, "work-email:" + normalized);
    }

    /** "r***@acme.co.in" — what the app shows after sending. */
    public static String mask(String normalized) {
        int at = normalized.indexOf('@');
        if (at <= 0) return "***";
        return normalized.charAt(0) + "***" + normalized.substring(at);
    }
}
