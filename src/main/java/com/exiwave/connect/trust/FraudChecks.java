package com.exiwave.connect.trust;

import com.exiwave.connect.domain.ConnectEnums.Industry;

import java.net.URI;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Automatic, explainable fraud checks for business verification and for published workflows. Pure functions:
 * the service feeds them data and stores the result on the request. BLOCK findings stop the submission;
 * HIGH / MEDIUM / LOW findings are shown to the reviewer (HIGH ones must be acknowledged before approving).
 */
public final class FraudChecks {
    private FraudChecks() {}

    public enum Severity { BLOCK, HIGH, MEDIUM, LOW }

    public record Finding(String code, Severity severity, String message) {
        String encoded() { return severity + ":" + code + ":" + message.replace('|', '/'); }
        static Finding decode(String s) {
            String[] p = s.split(":", 3);
            return p.length < 3 ? new Finding("UNKNOWN", Severity.LOW, s) : new Finding(p[1], Severity.valueOf(p[0]), p[2]);
        }
    }

    public static int score(List<Finding> fs) {
        int n = 0;
        for (Finding f : fs) n += switch (f.severity()) { case BLOCK -> 100; case HIGH -> 40; case MEDIUM -> 15; case LOW -> 5; };
        return Math.min(n, 100);
    }

    public static String encode(List<Finding> fs) { return String.join("|", fs.stream().map(Finding::encoded).toList()); }

    public static List<Finding> decode(String s) {
        if (s == null || s.isBlank()) return List.of();
        return Arrays.stream(s.split("\\|")).filter(x -> !x.isBlank()).map(Finding::decode).toList();
    }

    // ------------------------------------------------------------------ registration numbers

    private static final Pattern GSTIN = Pattern.compile("^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$");
    private static final Pattern CIN = Pattern.compile("^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$");
    private static final Pattern LLPIN = Pattern.compile("^[A-Z]{3}-[0-9]{4}$");
    private static final Pattern UDYAM = Pattern.compile("^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$");
    private static final String GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

    /** GSTIN: format and its check character (mod-36 algorithm published by GSTN). */
    public static boolean validGstin(String raw) {
        String g = raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
        if (!GSTIN.matcher(g).matches()) return false;
        int state = Integer.parseInt(g.substring(0, 2));
        if (state < 1 || state > 38 && state != 97 && state != 99) return false;
        int sum = 0;
        for (int i = 0; i < 14; i++) {
            int v = GST_CHARS.indexOf(g.charAt(i)) * (i % 2 == 0 ? 1 : 2);
            sum += v / 36 + v % 36;
        }
        int check = (36 - sum % 36) % 36;
        return g.charAt(14) == GST_CHARS.charAt(check);
    }

    /** Empty = the number has the right shape for its type (types without a fixed format are only length-checked). */
    public static Optional<String> registrationProblem(String type, String number) {
        String n = number == null ? "" : number.trim().toUpperCase(Locale.ROOT);
        boolean required = !Set.of("SHOP", "OTHER").contains(type);
        if (n.isEmpty()) return required ? Optional.of("Enter the " + label(type) + ".") : Optional.empty();
        if (n.length() > 40) return Optional.of("The registration number is too long.");
        return switch (type) {
            case "GSTIN" -> validGstin(n) ? Optional.empty() : Optional.of("That GSTIN isn't valid. Check all 15 characters.");
            case "CIN" -> CIN.matcher(n).matches() ? Optional.empty() : Optional.of("That CIN isn't valid (21 characters, e.g. U72900TG2020PTC123456).");
            case "LLPIN" -> LLPIN.matcher(n).matches() ? Optional.empty() : Optional.of("That LLPIN isn't valid (e.g. AAB-1234).");
            case "UDYAM" -> UDYAM.matcher(n).matches() ? Optional.empty() : Optional.of("That Udyam number isn't valid (e.g. UDYAM-TS-02-0012345).");
            default -> n.length() < 4 ? Optional.of("The registration number looks too short.") : Optional.empty();
        };
    }

    public static String label(String type) {
        return switch (type) {
            case "GSTIN" -> "GSTIN"; case "CIN" -> "company CIN"; case "LLPIN" -> "LLPIN"; case "UDYAM" -> "Udyam registration number";
            case "TRUST" -> "trust / society registration number"; case "GOVT" -> "government order or department code";
            case "SHOP" -> "shop & establishment licence number"; default -> "registration number";
        };
    }

    // ------------------------------------------------------------------ names that pretend to be someone else

    /** Brands and authorities scammers imitate. A real one can still apply — the reviewer sees the flag. */
    static final List<String> PROTECTED = List.of(
            "exiwave", "whatsapp", "telegram", "google", "gpay", "phonepe", "paytm", "bhim", "npci", "upi", "amazon", "flipkart", "myntra",
            "swiggy", "zomato", "ola", "uber", "rapido", "jio", "airtel", "vodafone", "bsnl", "irctc", "sbi", "state bank", "hdfc", "icici",
            "axis bank", "kotak", "pnb", "bank of baroda", "canara", "yes bank", "idfc", "indusind", "lic", "rbi", "reserve bank", "sebi",
            "uidai", "aadhaar", "aadhar", "income tax", "gst council", "epfo", "police", "cyber crime", "cybercrime", "customs", "trai",
            "microsoft", "apple", "netflix", "meta", "facebook", "instagram", "visa", "mastercard", "rupay", "fedex", "dhl", "blue dart",
            "india post", "tata", "reliance", "infosys", "wipro");
    private static final List<String> LURES = List.of("customer care", "customercare", "helpline", "help desk", "helpdesk", "refund", "kyc",
            "lottery", "lucky draw", "prize", "cashback", "loan approval", "instant loan", "work from home", "part time job", "investment plan",
            "crypto", "double your", "official support", "verification team");

    static String fold(String s) { return s == null ? "" : s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9 ]", " ").replaceAll("\\s+", " ").trim(); }

    private static boolean containsTerm(String folded, String term) {
        String squashed = folded.replace(" ", "");
        return (" " + folded + " ").contains(" " + term + " ") || (term.length() >= 5 && squashed.contains(term.replace(" ", "")));
    }

    public static List<Finding> nameChecks(String displayName, String handle, String legalName) {
        List<Finding> out = new ArrayList<>();
        String shown = fold(displayName) + " " + fold(handle == null ? "" : handle.replace('.', ' ').replace('_', ' ').replace('-', ' '));
        String legal = fold(legalName);
        for (String p : PROTECTED) {
            if (containsTerm(shown, p) && !containsTerm(legal, p)) {
                out.add(new Finding("IMPERSONATION", Severity.HIGH, "The name or handle uses \"" + p + "\" but the registered legal name doesn't."));
                break;
            }
        }
        for (String l : LURES) {
            if (containsTerm(shown, l)) { out.add(new Finding("LURE_WORDS", Severity.MEDIUM, "The name uses \"" + l + "\", common in scams.")); break; }
        }
        return out;
    }

    // ------------------------------------------------------------------ links

    static final Set<String> SHORTENERS = Set.of("bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "rb.gy", "ow.ly", "shorturl.at",
            "tiny.cc", "rebrand.ly", "s.id", "v.gd", "t.ly", "bit.do", "shorte.st", "adf.ly", "linktr.ee", "wa.me", "t.me");
    private static final Pattern URL = Pattern.compile("(?i)\\b((?:https?://|www\\.)[^\\s<>\"']+)");

    public static String host(String url) {
        try {
            String u = url.trim();
            if (!u.matches("(?i)^https?://.*")) u = "https://" + u;
            String h = URI.create(u).getHost();
            return h == null ? "" : h.toLowerCase(Locale.ROOT).replaceFirst("^www\\.", "");
        } catch (RuntimeException e) { return ""; }
    }

    /** Does {@code host} belong to {@code domain} (same or a sub-domain)? */
    public static boolean within(String host, String domain) {
        if (host == null || domain == null || host.isBlank() || domain.isBlank()) return false;
        String d = domain.toLowerCase(Locale.ROOT).replaceFirst("^www\\.", "");
        return host.equals(d) || host.endsWith("." + d);
    }

    /** Registrable part of a host, good enough for comparing an email domain with a website ("shop.acme.co.in" → "acme.co.in"). */
    public static String baseDomain(String host) {
        if (host == null) return "";
        String[] p = host.toLowerCase(Locale.ROOT).split("\\.");
        if (p.length <= 2) return host.toLowerCase(Locale.ROOT);
        String last2 = p[p.length - 2] + "." + p[p.length - 1];
        boolean secondLevel = Set.of("co", "com", "net", "org", "gov", "ac", "edu", "res", "nic", "gen", "firm", "ind").contains(p[p.length - 2]) && p[p.length - 1].length() == 2;
        return secondLevel ? p[p.length - 3] + "." + last2 : last2;
    }

    public static List<String> urls(String text) {
        if (text == null) return List.of();
        List<String> out = new ArrayList<>();
        Matcher m = URL.matcher(text);
        while (m.find()) out.add(m.group(1).replaceAll("[).,;!?]+$", ""));
        return out;
    }

    /**
     * Links a published workflow may send: https only, no link shorteners, and on the organization's allowed domains.
     * Returns one problem per offending link (empty = fine).
     */
    public static List<String> linkProblems(Collection<String> texts, Collection<String> allowedDomains) {
        List<String> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (String t : texts) {
            for (String u : urls(t)) {
                if (!seen.add(u)) continue;
                String h = host(u.replaceAll("\\{\\{[^}]*}}", "x"));
                if (u.toLowerCase(Locale.ROOT).startsWith("http://")) out.add("Use https for " + u + ".");
                else if (SHORTENERS.contains(h)) out.add("Link shorteners aren't allowed (" + h + ") — use the full address on your own domain.");
                else if (allowedDomains.stream().noneMatch(d -> within(h, d)))
                    out.add("The link " + u + " isn't on your organization's allowed domains (Settings → Link domains).");
            }
        }
        return out;
    }

    // ------------------------------------------------------------------ category rules

    /** Categories where mistakes hurt people: more documents and a mandatory registration number. */
    public static boolean sensitive(Industry c) { return c == Industry.BANKING || c == Industry.HEALTHCARE || c == Industry.GOVERNMENT; }

    public static int minDocuments(Industry c) { return sensitive(c) ? 2 : 1; }

    /**
     * Small businesses without a mailbox on their own domain may verify with a valid GSTIN + 2 documents instead; the
     * reviewer sees a HIGH finding and must acknowledge it. Never for banking, healthcare, government or education.
     */
    public static boolean noDomainRouteAllowed(Industry c) { return !sensitive(c) && c != Industry.EDUCATION && c != Industry.GOVERNMENT; }
    public static final int NO_DOMAIN_DOCUMENTS = 2;

    /** Registration types that make sense for a category. */
    public static Set<String> registrationTypes(Industry c) {
        return switch (c) {
            case GOVERNMENT -> Set.of("GOVT");
            case EDUCATION -> Set.of("TRUST", "CIN", "GSTIN", "GOVT", "OTHER");
            case BANKING -> Set.of("CIN", "GSTIN");
            case HEALTHCARE -> Set.of("CIN", "GSTIN", "TRUST", "OTHER");
            default -> Set.of("GSTIN", "CIN", "LLPIN", "UDYAM", "SHOP", "TRUST", "OTHER");
        };
    }
}
