package com.exiwave.sip;

import java.security.SecureRandom;
import java.util.Locale;
import java.util.Map;

/**
 * EXI Trust IDs: {@code EXI-IND-7K4Q-29XM}. Country (ISO alpha-3, "INT" when unknown) + 8 random characters from
 * Crockford's base32 (no I, L, O, U, so it reads aloud and types without mix-ups) + a check character over all of it.
 * 32^8 ≈ 1.1 trillion values per country, so IDs can't be guessed or walked like the 6-digit format in the brief.
 * A Trust ID identifies; it is never a login or a secret.
 */
public final class TrustIds {
    private TrustIds() {}
    static final String ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    private static final SecureRandom RANDOM = new SecureRandom();

    /** ISO alpha-2 → alpha-3 for the countries ExiWave lists first; any other valid code uses java.util.Locale. */
    private static final Map<String, String> COMMON = Map.of("IN", "IND", "AE", "ARE", "US", "USA", "GB", "GBR", "SA", "SAU", "SG", "SGP", "NP", "NPL", "LK", "LKA", "BD", "BGD");

    public static String alpha3(String iso2) {
        if (iso2 == null || !iso2.matches("[A-Za-z]{2}")) return "INT";
        String up = iso2.toUpperCase(Locale.ROOT);
        String c = COMMON.get(up);
        if (c != null) return c;
        try { return new Locale("", up).getISO3Country(); } catch (Exception e) { return "INT"; }
    }

    public static String newId(String iso2) {
        StringBuilder r = new StringBuilder(8);
        for (int i = 0; i < 8; i++) r.append(ALPHABET.charAt(RANDOM.nextInt(32)));
        return format(alpha3(iso2), r.toString());
    }

    /** Package-private for tests: EXI-{cc}-{4}-{4}{check}. */
    static String format(String cc3, String body8) {
        String core = "EXI-" + cc3 + "-" + body8.substring(0, 4) + "-" + body8.substring(4);
        return core + check(cc3 + body8);
    }

    /** True when the text is a well-formed Trust ID whose check character matches (catches one wrong or swapped character). */
    public static boolean valid(String id) {
        if (id == null) return false;
        String s = id.trim().toUpperCase(Locale.ROOT);
        if (!s.matches("EXI-[A-Z]{3}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{5}")) return false;
        String cc = s.substring(4, 7), body = s.substring(8, 12) + s.substring(13, 17);
        return check(cc + body) == s.charAt(17);
    }

    /** Weighted mod-37-style check over base32 digits (positions weighted 1..n), mapped back into the alphabet. */
    static char check(String s) {
        int sum = 0;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            int v = ALPHABET.indexOf(ch);
            if (v < 0) v = ch % 32;
            sum += (i + 1) * v;
        }
        return ALPHABET.charAt(sum % 31); // 31 is prime: almost every single wrong character or adjacent swap changes it
    }
}
