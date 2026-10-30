package com.exiwave.connect.catalog;

import com.exiwave.connect.domain.ConnectEnums.Availability;
import com.exiwave.connect.support.LinkPolicy;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import java.util.regex.Pattern;

/**
 * Maps a business system's catalog response onto catalog items. Pure and strict: anything that doesn't fit is
 * dropped with a reason (never guessed), links must pass the organization's link policy, and prices must be exact.
 *
 * <p>Mapping keys (values are dotted paths into one item of the response, e.g. {@code "variants.0.price"}):
 * externalId*, name*, description, category, price, currency, url, imageUrl, stock, availability. Plus
 * {@code priceUnit} = MAJOR (1499.00, default) | MINOR (149900) and {@code currencyFixed} = "INR" when the
 * response has no currency field.</p>
 */
public final class CatalogMapper {
    public static final int MAX_ITEMS = 500;
    public static final Set<String> KEYS = Set.of("externalId", "name", "description", "category", "price", "currency", "url", "imageUrl", "stock", "availability",
            "priceUnit", "currencyFixed");
    private static final Pattern PATH = Pattern.compile("[A-Za-z0-9_$-]{1,60}(\\.[A-Za-z0-9_$-]{1,60}){0,7}");
    private static final Pattern CURRENCY = Pattern.compile("[A-Z]{3}");

    public record Mapped(String externalId, String name, String description, String category, Long priceMinor, String currency, String url, String imageUrl,
                         Availability availability) {}

    public record Result(List<Mapped> items, int skipped, List<String> warnings, boolean truncated) {}

    private CatalogMapper() {}

    /** Problems with a mapping definition itself (shown when saving a source). */
    public static List<String> checkMapping(Map<String, Object> mapping, String itemsPath) {
        List<String> errs = new ArrayList<>();
        if (mapping == null) return List.of("The mapping is empty.");
        for (String k : mapping.keySet()) if (!KEYS.contains(k)) errs.add("Unknown mapping field '" + k + "'.");
        for (String req : List.of("externalId", "name")) if (blank(mapping.get(req))) errs.add("Map a field to '" + req + "'.");
        for (Map.Entry<String, Object> e : mapping.entrySet()) {
            if (e.getKey().equals("priceUnit") || e.getKey().equals("currencyFixed") || blank(e.getValue())) continue;
            if (!PATH.matcher(String.valueOf(e.getValue())).matches()) errs.add("'" + e.getKey() + "' must be a field path like price or details.price.");
        }
        Object unit = mapping.get("priceUnit");
        if (!blank(unit) && !List.of("MAJOR", "MINOR").contains(String.valueOf(unit))) errs.add("priceUnit must be MAJOR or MINOR.");
        Object fixed = mapping.get("currencyFixed");
        if (!blank(fixed) && !CURRENCY.matcher(String.valueOf(fixed)).matches()) errs.add("currencyFixed must be a 3-letter currency code such as INR.");
        if (itemsPath != null && !itemsPath.isBlank() && !PATH.matcher(itemsPath).matches()) errs.add("The items path must look like products or data.items.");
        return errs;
    }

    public static Result map(Object body, String itemsPath, Map<String, Object> mapping, List<String> allowedDomains) {
        List<String> warnings = new ArrayList<>();
        Object list = itemsPath == null || itemsPath.isBlank() ? body : at(body, itemsPath);
        if (!(list instanceof List<?> raw)) {
            warnings.add(itemsPath == null || itemsPath.isBlank() ? "The response is not a list of items; set the items path." : "No list found at '" + itemsPath + "'.");
            return new Result(List.of(), 0, warnings, false);
        }
        boolean truncated = raw.size() > MAX_ITEMS;
        if (truncated) warnings.add("Only the first " + MAX_ITEMS + " items were imported (the response had " + raw.size() + ").");
        String unit = blank(mapping.get("priceUnit")) ? "MAJOR" : String.valueOf(mapping.get("priceUnit"));
        String fixedCurrency = blank(mapping.get("currencyFixed")) ? null : String.valueOf(mapping.get("currencyFixed"));
        List<Mapped> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        int skipped = 0;
        for (int i = 0; i < Math.min(raw.size(), MAX_ITEMS); i++) {
            Object it = raw.get(i);
            String where = "Item " + (i + 1);
            String ext = scalar(it, mapping.get("externalId"));
            String name = scalar(it, mapping.get("name"));
            if (ext == null || ext.isBlank() || ext.length() > 120) { skipped++; note(warnings, where + ": missing or too long id."); continue; }
            if (!seen.add(ext)) { skipped++; note(warnings, where + ": duplicate id " + ext + "."); continue; }
            if (name == null || name.isBlank()) { skipped++; note(warnings, where + " (" + ext + "): missing name."); continue; }
            Long minor = null;
            String currency = null;
            String priceRaw = scalar(it, mapping.get("price"));
            if (priceRaw != null && !priceRaw.isBlank()) {
                currency = fixedCurrency != null ? fixedCurrency : upper(scalar(it, mapping.get("currency")));
                if (currency == null || !CURRENCY.matcher(currency).matches()) { note(warnings, ext + ": price ignored (no valid currency)."); currency = null; }
                else {
                    try {
                        BigDecimal p = new BigDecimal(priceRaw.trim());
                        if (p.signum() < 0) throw new NumberFormatException();
                        int digits = CatalogService.ZERO_DECIMAL.contains(currency) ? 0 : 2;
                        minor = "MINOR".equals(unit) ? p.setScale(0, RoundingMode.UNNECESSARY).longValueExact() : p.movePointRight(digits).setScale(0, RoundingMode.UNNECESSARY).longValueExact();
                    } catch (ArithmeticException | NumberFormatException e) {
                        note(warnings, ext + ": price '" + cut(priceRaw, 20) + "' is not an exact amount; ignored.");
                        currency = null;
                    }
                }
            }
            String url = link(scalar(it, mapping.get("url")), allowedDomains, ext, "link", warnings);
            String image = link(scalar(it, mapping.get("imageUrl")), allowedDomains, ext, "image", warnings);
            out.add(new Mapped(ext, cut(name.trim(), 120), cut(nz(scalar(it, mapping.get("description"))).trim(), 1000), cut(nz(scalar(it, mapping.get("category"))).trim(), 60),
                    minor, minor == null ? null : currency, url, image, availability(scalar(it, mapping.get("stock")), scalar(it, mapping.get("availability")))));
        }
        return new Result(out, skipped, warnings, truncated);
    }

    static Availability availability(String stock, String status) {
        if (stock != null && !stock.isBlank()) {
            try {
                long n = new BigDecimal(stock.trim()).longValue();
                return n <= 0 ? Availability.OUT_OF_STOCK : n <= 5 ? Availability.LIMITED : Availability.AVAILABLE;
            } catch (NumberFormatException ignored) { /* fall through to the status field */ }
        }
        if (status == null) return Availability.AVAILABLE;
        String s = status.trim().toUpperCase(Locale.ROOT).replace(' ', '_').replace('-', '_');
        return switch (s) {
            case "OUT_OF_STOCK", "OUTOFSTOCK", "SOLD_OUT", "UNAVAILABLE_NOW", "FALSE", "0" -> Availability.OUT_OF_STOCK;
            case "LIMITED", "LOW_STOCK", "FEW_LEFT" -> Availability.LIMITED;
            case "UNAVAILABLE", "DISCONTINUED", "INACTIVE" -> Availability.UNAVAILABLE;
            default -> Availability.AVAILABLE;
        };
    }

    private static String link(String url, List<String> domains, String ext, String what, List<String> warnings) {
        if (url == null || url.isBlank()) return null;
        String ok = LinkPolicy.allowedOrNull(url.trim(), domains);
        if (ok == null) note(warnings, ext + ": " + what + " dropped (must be https on an allowed link domain).");
        return ok;
    }

    /** Dotted-path lookup; list indexes as numbers ("variants.0.price"). */
    @SuppressWarnings("unchecked")
    static Object at(Object root, String path) {
        Object cur = root;
        for (String part : path.split("\\.")) {
            if (cur instanceof Map<?, ?> m) cur = ((Map<String, Object>) m).get(part);
            else if (cur instanceof List<?> l && part.matches("\\d{1,4}")) { int i = Integer.parseInt(part); cur = i < l.size() ? l.get(i) : null; }
            else return null;
        }
        return cur;
    }

    private static String scalar(Object item, Object path) {
        if (blank(path)) return null;
        Object v = at(item, String.valueOf(path));
        if (v == null || v instanceof Map || v instanceof List) return null;
        if (v instanceof Double d) return BigDecimal.valueOf(d).toPlainString();
        if (v instanceof BigDecimal b) return b.toPlainString();
        return String.valueOf(v);
    }

    private static void note(List<String> w, String s) { if (w.size() < 50) w.add(s); }
    private static boolean blank(Object o) { return o == null || String.valueOf(o).isBlank(); }
    private static String nz(String s) { return s == null ? "" : s; }
    private static String upper(String s) { return s == null ? null : s.trim().toUpperCase(Locale.ROOT); }
    private static String cut(String s, int n) { return s.length() <= n ? s : s.substring(0, n); }
}
