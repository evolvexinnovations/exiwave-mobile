package com.exiwave.connect.orders;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.ConnectEnums.ConnectorAuth;
import com.exiwave.connect.domain.ConnectEnums.ConnectorMode;
import com.exiwave.connect.domain.ConnectEnums.ConnectorType;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Connector;
import com.exiwave.connect.integration.ConnectorService;
import com.exiwave.connect.integration.IntegrationGateway;
import com.exiwave.connect.integration.IntegrationGateway.CallResult;
import com.exiwave.connect.integration.SecretCipher;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.web.ConnectDtos.ConnectorView;
import com.exiwave.connect.web.ConnectDtos.SaveConnector;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * The shop's own order system, connected step by step: Shopify, WooCommerce, Shiprocket, or any other software with an API.
 * Each one is an ordinary HTTP connector (same SSRF guard, encrypted secret, call log) with a preset. This class knows how to
 * ask each system about one order and turns the answer into words a customer understands ("Shipped", tracking link,
 * expected date) — and how to note a return / exchange request in the systems that allow it.
 */
@Service
public class OrderSystems {
    public enum Kind { SHOPIFY, WOOCOMMERCE, SHIPROCKET, CUSTOM }

    /** What the owner fills in. Only the fields of the chosen system are used. Secrets are encrypted and never returned. */
    public record ConnectRequest(@NotNull Kind system, @Size(max = 120) String name,
                                 @Size(max = 200) String store, @Size(max = 500) String token, @Size(max = 500) String tokenSecret,
                                 @Size(max = 200) String email, @Size(max = 200) String password,
                                 @Size(max = 500) String baseUrl, ConnectorAuth authType, @Size(max = 64) String authHeader,
                                 @Size(max = 300) String lookupPath, @Size(max = 300) String updatePath, @Size(max = 8) String updateMethod) {}
    /** One order, in plain words. {@code fields} (tests only): every value found, by path, to pick the right ones for "Other". */
    public record Lookup(boolean found, String orderNumber, String status, String trackingUrl, String trackingNumber, String eta, String summary,
                         String orderId, Map<String, String> fields, String error, boolean notTheirs) {
        Lookup(boolean found, String orderNumber, String status, String trackingUrl, String trackingNumber, String eta, String summary,
               String orderId, Map<String, String> fields, String error) {
            this(found, orderNumber, status, trackingUrl, trackingNumber, eta, summary, orderId, fields, error, false);
        }
        Lookup hidden() { return new Lookup(false, orderNumber, null, null, null, null, null, null, Map.of(), null, true); }
    }
    public record Recorded(boolean recorded, String where) {}
    public record FieldMap(@Size(max = 200) String statusPath, @Size(max = 200) String trackingPath, @Size(max = 200) String etaPath) {}

    private static final Pattern SHOP = Pattern.compile("[a-z0-9][a-z0-9-]{0,60}");
    static final String SHOPIFY_API = "2024-10";
    static final String SHIPROCKET_BASE = "https://apiv2.shiprocket.in/v1/external";

    private final ConnectorService connectorService;
    private final ConnectRepositories.Connectors connectors;
    private final IntegrationGateway gateway;
    private final SecretCipher cipher;
    private final ConnectAccess access;
    private final AuditService audit;
    private final Clock clock;
    private final Map<UUID, Token> tokens = new ConcurrentHashMap<>();
    private final com.exiwave.identity.UserRepository users;
    private record Token(String value, Instant expires) {}

    public OrderSystems(ConnectorService connectorService, ConnectRepositories.Connectors connectors, IntegrationGateway gateway, SecretCipher cipher,
                        ConnectAccess access, AuditService audit, Clock clock, com.exiwave.identity.UserRepository users) {
        this.users = users;
        this.connectorService = connectorService; this.connectors = connectors; this.gateway = gateway; this.cipher = cipher;
        this.access = access; this.audit = audit; this.clock = clock;
    }

    // ---------------------------------------------------------------- connect + test (console)

    public ConnectorView connect(AuthenticatedUser me, UUID orgId, ConnectRequest r) {
        Map<String, Object> cfg = new LinkedHashMap<>();
        cfg.put("preset", r.system().name());
        String name = r.name() == null || r.name().isBlank() ? null : r.name().trim();
        SaveConnector save = switch (r.system()) {
            case SHOPIFY -> {
                String shop = shopName(r.store());
                if (blank(r.token())) throw ApiException.badRequest("Paste the Admin API access token (it starts with shpat_).");
                cfg.put("healthPath", "/shop.json");
                yield new SaveConnector(name != null ? name : "Shopify — " + shop, ConnectorType.HTTP_API, ConnectorMode.LIVE,
                        "https://" + shop + ".myshopify.com/admin/api/" + SHOPIFY_API, ConnectorAuth.API_KEY_HEADER, "X-Shopify-Access-Token", r.token().trim(), cfg, null);
            }
            case WOOCOMMERCE -> {
                String site = siteUrl(r.store());
                if (blank(r.token()) || blank(r.tokenSecret())) throw ApiException.badRequest("Paste both the consumer key (ck_…) and the consumer secret (cs_…).");
                cfg.put("healthPath", "/orders?per_page=1");
                yield new SaveConnector(name != null ? name : "WooCommerce — " + host(site), ConnectorType.HTTP_API, ConnectorMode.LIVE,
                        site + "/wp-json/wc/v3", ConnectorAuth.BASIC, null, r.token().trim() + ":" + r.tokenSecret().trim(), cfg, null);
            }
            case SHIPROCKET -> {
                if (blank(r.email()) || blank(r.password())) throw ApiException.badRequest("Enter the API user's email and password from Shiprocket.");
                yield new SaveConnector(name != null ? name : "Shiprocket", ConnectorType.HTTP_API, ConnectorMode.LIVE, SHIPROCKET_BASE, ConnectorAuth.NONE, null,
                        Json.write(Map.of("email", r.email().trim(), "password", r.password())), cfg, null);
            }
            case CUSTOM -> {
                if (blank(r.lookupPath()) || !r.lookupPath().contains("{order}"))
                    throw ApiException.badRequest("Give the address to look up one order, with {order} where the order number goes — e.g. /orders/{order}.");
                cfg.put("lookupPath", r.lookupPath().trim());
                if (!blank(r.updatePath())) {
                    cfg.put("updatePath", r.updatePath().trim());
                    String m = blank(r.updateMethod()) ? "POST" : r.updateMethod().trim().toUpperCase(Locale.ROOT);
                    if (!Set.of("POST", "PUT", "PATCH").contains(m)) throw ApiException.badRequest("Use POST, PUT or PATCH to record requests.");
                    cfg.put("updateMethod", m);
                }
                yield new SaveConnector(name != null ? name : "Order system", ConnectorType.HTTP_API, ConnectorMode.LIVE, r.baseUrl(),
                        r.authType() == null ? ConnectorAuth.NONE : r.authType(), r.authHeader(), blank(r.token()) ? null : r.token().trim(), cfg, null);
            }
        };
        ConnectorView v = connectorService.create(me, orgId, save);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "ORDER_SYSTEM_CONNECTED", "connector", v.id().toString(), "SUCCESS", r.system().name());
        return v;
    }

    /** Looks up one real order and shows exactly what a customer would be told (and, for "Other", every field found). */
    public Lookup test(AuthenticatedUser me, UUID orgId, UUID connectorId, String orderNumber) {
        OrgContext ctx = access.require(me, orgId, Permission.CONNECTOR_MANAGE);
        Connector c = connectors.findByIdAndOrgId(connectorId, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Connector"));
        Lookup l = lookup(c, orderNumber, null, null, true);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "ORDER_SYSTEM_TESTED", "connector", connectorId.toString(), l.error() == null ? "SUCCESS" : "FAILURE", null);
        return l;
    }

    /** What the wizard's "Look it up in my system" shows after a try: every field the system answered with, or why it couldn't. */
    public record TryResult(boolean ok, Integer status, Map<String, String> fields, String error) {}

    /**
     * "Look it up in my system": asks the connected system once with a sample answer, the way the chat will
     * ({@code path} like {@code /accounts/{answer}}; the answer is URL-encoded), and returns the fields it sent back.
     */
    public TryResult tryLookup(AuthenticatedUser me, UUID orgId, UUID connectorId, String path, String answer) {
        OrgContext ctx = access.require(me, orgId, Permission.CONNECTOR_MANAGE);
        Connector c = connectors.findByIdAndOrgId(connectorId, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Connector"));
        String p = lookupPath(path);
        String a = answer == null ? "" : answer.trim();
        if (a.isEmpty() || a.length() > 100) throw ApiException.badRequest("Type a sample answer (what a customer would send).");
        CallResult r = call(c, "GET", p.replace("{answer}", enc(a)), null, null, null);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "LOOKUP_TRIED", "connector", connectorId.toString(), r.ok() ? "SUCCESS" : "FAILURE", null);
        if (!r.ok()) {
            String why = r.status() != null && r.status() == 404 ? "Your system says it has nothing for “" + a + "”. Try an answer that exists, or check the address."
                    : plainError(Kind.CUSTOM, r);
            return new TryResult(false, r.status(), Map.of(), why);
        }
        Map<String, String> f = flatten(r.body());
        if (f.isEmpty()) return new TryResult(false, r.status(), Map.of(), "Your system answered, but not with details we can read (it needs to send JSON).");
        return new TryResult(true, r.status(), f, null);
    }

    /** The lookup address: starts with "/", contains {answer} once, no full URLs (the connector holds the web address). */
    public static String lookupPath(String path) {
        String p = path == null ? "" : path.trim();
        if (!p.startsWith("/")) p = "/" + p;
        if (p.length() > 300 || p.contains("://") || p.contains("..") || p.contains(" ")) throw ApiException.badRequest("Write the address like /accounts/{answer}.");
        int i = p.indexOf("{answer}");
        if (i < 0 || p.indexOf("{answer}", i + 1) >= 0) throw ApiException.badRequest("Put {answer} once where the customer's answer goes, e.g. /accounts/{answer}.");
        return p;
    }

    /** "Other software": which fields hold the status, the tracking link and the expected date (picked from a test). */
    public ConnectorView saveFields(AuthenticatedUser me, UUID orgId, UUID connectorId, FieldMap f) {
        OrgContext ctx = access.require(me, orgId, Permission.CONNECTOR_MANAGE);
        Connector c = connectors.findByIdAndOrgId(connectorId, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Connector"));
        Map<String, Object> cfg = new LinkedHashMap<>(Json.map(c.getConfig()));
        if (!Kind.CUSTOM.name().equals(cfg.get("preset"))) throw ApiException.badRequest("Only \"Other software\" needs its fields chosen.");
        for (String[] kv : new String[][]{{"statusPath", f.statusPath()}, {"trackingPath", f.trackingPath()}, {"etaPath", f.etaPath()}}) {
            if (blank(kv[1])) cfg.remove(kv[0]);
            else if (!kv[1].matches("[A-Za-z0-9_.\\-\\[\\]]{1,200}")) throw ApiException.badRequest("That field name isn't valid.");
            else cfg.put(kv[0], kv[1].trim());
        }
        return connectorService.update(me, orgId, connectorId, new SaveConnector(c.getName(), c.getType(), c.getMode(), c.getBaseUrl(), c.getAuthType(),
                c.getAuthHeader(), null, cfg, c.getVersion()));
    }

    // ---------------------------------------------------------------- runtime (chat steps)

    public static Kind kindOf(Connector c) {
        Object p = Json.map(c.getConfig()).get("preset");
        try { return p == null ? Kind.CUSTOM : Kind.valueOf(String.valueOf(p)); } catch (IllegalArgumentException e) { return Kind.CUSTOM; }
    }

    /**
     * The lookup a customer's chat makes. An order that carries a phone number is only shown to the customer whose ExiWave
     * number matches it (last 10 digits) — otherwise anyone could type someone else's order number and see its status and
     * tracking link. The customer's number is compared here and never sent to the shop's system. Orders with no phone on
     * them (e.g. courier tracking, which is public by AWB anyway) are shown.
     */
    public Lookup lookupFor(Connector c, String rawOrder, UUID customerUserId, UUID executionId, String nodeId) {
        Lookup l = lookup(c, rawOrder, executionId, nodeId, true);
        if (!l.found()) return strip(l);
        return belongsTo(l.fields(), customerUserId) ? strip(l) : l.hidden();
    }

    private static Lookup strip(Lookup l) {
        return new Lookup(l.found(), l.orderNumber(), l.status(), l.trackingUrl(), l.trackingNumber(), l.eta(), l.summary(), l.orderId(), Map.of(), l.error(), l.notTheirs());
    }

    /** True when the order has no phone on it, or one of its phones is the customer's. */
    boolean belongsTo(Map<String, String> fields, UUID customerUserId) {
        List<String> phones = orderPhones(fields);
        if (phones.isEmpty()) return true;
        String mine = customerUserId == null ? null : users.findById(customerUserId).map(com.exiwave.identity.User::getPhoneE164).map(OrderSystems::last10).orElse(null);
        return mine != null && phones.contains(mine);
    }

    /** Every phone number on the order (any field whose name says phone / mobile), as last-10 digits. */
    static List<String> orderPhones(Map<String, String> fields) {
        List<String> out = new ArrayList<>();
        for (var e : fields.entrySet()) {
            String key = e.getKey().toLowerCase(Locale.ROOT);
            String leaf = key.contains(".") ? key.substring(key.lastIndexOf('.') + 1) : key;
            if (!(key.startsWith("_phone.") || leaf.contains("phone") || leaf.contains("mobile"))) continue;
            String d = last10(e.getValue());
            if (d != null && !out.contains(d)) out.add(d);
        }
        return out;
    }

    /** Phone-like values under any key named …phone… / …mobile…, anywhere in the answer. */
    static List<String> allPhones(Object root) {
        List<String> out = new ArrayList<>();
        Deque<Object> q = new ArrayDeque<>();
        q.add(root == null ? Map.of() : root);
        int seen = 0;
        while (!q.isEmpty() && seen++ < 20_000) {
            Object o = q.poll();
            if (o instanceof Map<?, ?> m) {
                for (var e : m.entrySet()) {
                    String k = String.valueOf(e.getKey()).toLowerCase(Locale.ROOT);
                    if ((k.contains("phone") || k.contains("mobile")) && !(e.getValue() instanceof Map) && !(e.getValue() instanceof List)) {
                        String v = str(e.getValue());
                        if (v != null && !out.contains(v)) out.add(v);
                    } else q.add(e.getValue());
                }
            } else if (o instanceof List<?> l) q.addAll(l);
        }
        return out;
    }

    static String last10(String s) {
        if (s == null) return null;
        String d = s.replaceAll("\\D", "");
        if (d.length() < 8) return null;
        return d.length() > 10 ? d.substring(d.length() - 10) : d;
    }

    /** Asks the system about one order. Never throws for "not found"; {@code error} is set when the system couldn't be asked. */
    public Lookup lookup(Connector c, String rawOrder, UUID executionId, String nodeId, boolean withFields) {
        String order = cleanOrder(rawOrder);
        if (order == null) return new Lookup(false, rawOrder, null, null, null, null, null, null, Map.of(), null);
        Kind k = kindOf(c);
        Map<String, Object> cfg = Json.map(c.getConfig());
        CallResult r = switch (k) {
            case SHOPIFY -> call(c, "GET", "/orders.json?status=any&limit=1&fields=id,name,fulfillment_status,financial_status,cancelled_at,fulfillments,tags,note,phone,customer,shipping_address,billing_address&name="
                    + enc(order.startsWith("#") ? order : "#" + order), null, executionId, nodeId);
            case WOOCOMMERCE -> call(c, "GET", "/orders/" + enc(order), null, executionId, nodeId);
            case SHIPROCKET -> call(c, "GET", "/courier/track?order_id=" + enc(order), null, executionId, nodeId);
            case CUSTOM -> call(c, "GET", String.valueOf(cfg.getOrDefault("lookupPath", "")).replace("{order}", enc(order)), null, executionId, nodeId);
        };
        if (executionId == null && (r.ok() || (r.status() != null && r.status() == 404))) gateway.recordCheck(c, new CallResult("SUCCESS", r.status(), null, r.durationMs(), null, false, false));
        if (!r.ok()) {
            if (r.status() != null && r.status() == 404) return new Lookup(false, order, null, null, null, null, null, null, Map.of(), null);
            if (executionId == null) gateway.recordCheck(c, r);
            String why = plainError(k, r);
            return new Lookup(false, order, null, null, null, null, null, null, Map.of(), why);
        }
        Map<String, String> fields = withFields ? flatten(r.body()) : Map.of();
        if (withFields) {   // every phone on the order, however deep or late in the answer (the ownership check needs all of them)
            fields = new LinkedHashMap<>(fields);
            int n = 0;
            for (String ph : allPhones(r.body())) fields.put("_phone." + (n++), ph);
        }
        Lookup l = switch (k) {
            case SHOPIFY -> shopify(order, r.body(), fields);
            case WOOCOMMERCE -> woo(order, r.body(), fields);
            case SHIPROCKET -> shiprocket(order, r.body(), fields);
            case CUSTOM -> custom(order, r.body(), cfg, fields);
        };
        return l;
    }

    /** Notes a return / exchange / cancellation request in the order system where it allows it (the team always gets a task too). */
    public Recorded record(Connector c, String rawOrder, String kind, String reason, UUID executionId, String nodeId) {
        return record(c, rawOrder, kind, reason, null, false, executionId, nodeId);
    }

    /** A customer's request: noted on the order only if the order is theirs (same phone rule as {@link #lookupFor}). */
    public Recorded recordFor(Connector c, String rawOrder, String kind, String reason, UUID customerUserId, UUID executionId, String nodeId) {
        return record(c, rawOrder, kind, reason, customerUserId, true, executionId, nodeId);
    }

    private Recorded record(Connector c, String rawOrder, String kind, String reason, UUID customer, boolean check, UUID executionId, String nodeId) {
        String order = cleanOrder(rawOrder);
        if (order == null) return new Recorded(false, null);
        if (check && kindOf(c) != Kind.SHIPROCKET) {
            Lookup l = lookup(c, order, executionId, nodeId, true);
            if (!l.found() || !belongsTo(l.fields(), customer)) return new Recorded(false, null);   // the team's task still has it
        }
        String what = switch (Objects.toString(kind, "RETURN")) { case "EXCHANGE" -> "Exchange"; case "CANCEL" -> "Cancellation"; default -> "Return"; };
        String note = "[ExiWave chat] " + what + " requested" + (blank(reason) ? "" : ": " + reason.trim());
        switch (kindOf(c)) {
            case SHOPIFY -> {
                Lookup l = lookup(c, order, executionId, nodeId, true);
                if (!l.found() || l.orderId() == null) return new Recorded(false, null);
                String tags = Objects.toString(l.fields().get("orders.0.tags"), "");
                String old = Objects.toString(l.fields().get("orders.0.note"), "");
                String tag = what.toLowerCase(Locale.ROOT) + "-requested";
                Map<String, Object> body = Map.of("order", Map.of("id", Long.parseLong(l.orderId()), "tags", tags.isBlank() ? tag : tags + ", " + tag,
                        "note", (old.isBlank() ? "" : old + "\n") + note));
                CallResult r = call(c, "PUT", "/orders/" + l.orderId() + ".json", Json.write(body), executionId, nodeId);
                return new Recorded(r.ok(), r.ok() ? "Shopify order note and tag \"" + tag + "\"" : null);
            }
            case WOOCOMMERCE -> {
                CallResult r = call(c, "POST", "/orders/" + enc(order) + "/notes", Json.write(Map.of("note", note, "customer_note", false)), executionId, nodeId);
                return new Recorded(r.ok(), r.ok() ? "WooCommerce order note" : null);
            }
            case SHIPROCKET -> { return new Recorded(false, null); }   // a courier: returns are arranged by the shop's team
            default -> {
                Map<String, Object> cfg = Json.map(c.getConfig());
                if (cfg.get("updatePath") == null) return new Recorded(false, null);
                String path = String.valueOf(cfg.get("updatePath")).replace("{order}", enc(order));
                CallResult r = call(c, String.valueOf(cfg.getOrDefault("updateMethod", "POST")), path,
                        Json.write(Map.of("orderNumber", order, "type", what.toUpperCase(Locale.ROOT), "reason", Objects.toString(reason, ""), "source", "exiwave-chat")), executionId, nodeId);
                return new Recorded(r.ok(), r.ok() ? "your order system" : null);
            }
        }
    }

    // ---------------------------------------------------------------- each system's answer → plain words

    static Lookup shopify(String order, Object body, Map<String, String> fields) {
        Object o = path(body, "orders.0");
        if (o == null) return notFound(order, fields);
        String cancelled = str(path(o, "cancelled_at"));
        String ful = str(path(o, "fulfillment_status"));
        String ship = str(path(o, "fulfillments.0.shipment_status"));
        String status = cancelled != null ? "Cancelled"
                : ship != null ? switch (ship) {
                    case "delivered" -> "Delivered";
                    case "out_for_delivery" -> "Out for delivery";
                    case "in_transit", "confirmed", "label_printed", "label_purchased" -> "On the way";
                    case "attempted_delivery" -> "Delivery attempted — the courier will try again";
                    case "ready_for_pickup" -> "Ready for pickup";
                    case "failure" -> "There is a problem with the delivery — our team will contact you";
                    default -> "Shipped";
                }
                : ful == null ? "Order received — being packed" : "fulfilled".equals(ful) ? "Shipped" : "partial".equals(ful) ? "Partly shipped" : capital(ful);
        return found(order, status, str(path(o, "fulfillments.0.tracking_url")), str(path(o, "fulfillments.0.tracking_number")), null, str(path(o, "id")), fields);
    }

    static Lookup woo(String order, Object body, Map<String, String> fields) {
        String s = str(path(body, "status"));
        if (s == null) return notFound(order, fields);
        String status = switch (s) {
            case "pending" -> "Waiting for payment";
            case "processing" -> "Payment received — being packed";
            case "on-hold" -> "On hold — our team will contact you";
            case "completed" -> "Completed";
            case "cancelled" -> "Cancelled";
            case "refunded" -> "Refunded";
            case "failed" -> "Payment failed";
            case "shipped" -> "Shipped";
            default -> capital(s.replace('-', ' '));
        };
        String tracking = find(body, Set.of("tracking_link", "tracking_url", "custom_tracking_link"));
        return found(order, status, tracking, find(body, Set.of("tracking_number", "tracking_id")), find(body, Set.of("date_shipped", "estimated_delivery")),
                str(path(body, "id")), fields);
    }

    static Lookup shiprocket(String order, Object body, Map<String, String> fields) {
        String current = find(body, Set.of("current_status"));
        Object trackStatus = findValue(body, "track_status");
        if (current == null && (trackStatus == null || "0".equals(String.valueOf(trackStatus)))) {
            String err = find(body, Set.of("error"));
            return err != null && err.toLowerCase(Locale.ROOT).contains("cancel") ? found(order, "Cancelled", null, null, null, null, fields) : notFound(order, fields);
        }
        return found(order, current == null ? "Shipped" : capital(current.toLowerCase(Locale.ROOT)), find(body, Set.of("track_url")), find(body, Set.of("awb_code", "awb")),
                find(body, Set.of("edd", "etd")), null, fields);
    }

    static Lookup custom(String order, Object body, Map<String, Object> cfg, Map<String, String> fields) {
        String status = cfg.get("statusPath") != null ? str(path(body, String.valueOf(cfg.get("statusPath"))))
                : find(body, Set.of("status", "order_status", "orderStatus", "current_status", "state", "fulfillment_status"));
        if (status == null) return notFound(order, fields);
        String tracking = cfg.get("trackingPath") != null ? str(path(body, String.valueOf(cfg.get("trackingPath")))) : find(body, Set.of("tracking_url", "trackingUrl", "track_url", "tracking_link"));
        String eta = cfg.get("etaPath") != null ? str(path(body, String.valueOf(cfg.get("etaPath")))) : find(body, Set.of("eta", "edd", "expected_delivery", "expectedDelivery", "estimated_delivery"));
        return found(order, capital(status.replace('_', ' ')), tracking, find(body, Set.of("tracking_number", "trackingNumber", "awb")), eta, null, fields);
    }

    private static Lookup found(String order, String status, String tracking, String number, String eta, String id, Map<String, String> fields) {
        String link = tracking != null && tracking.startsWith("https://") ? tracking : null;
        StringBuilder sum = new StringBuilder("Order ").append(order).append(": ").append(status).append('.');
        if (eta != null) sum.append(" Expected: ").append(eta.length() > 10 && eta.charAt(10) == 'T' ? eta.substring(0, 10) : eta).append('.');
        if (link != null) sum.append("\nTrack it here: ").append(link);
        else if (number != null) sum.append("\nTracking number: ").append(number);
        return new Lookup(true, order, status, link, number, eta, sum.toString(), id, fields, null);
    }
    private static Lookup notFound(String order, Map<String, String> fields) { return new Lookup(false, order, null, null, null, null, null, null, fields, null); }

    // ---------------------------------------------------------------- helpers

    private CallResult call(Connector c, String method, String path, String body, UUID executionId, String nodeId) {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Accept", "application/json");
        if (body != null) h.put("Content-Type", "application/json");
        if (kindOf(c) == Kind.SHIPROCKET) {
            String t = shiprocketToken(c, executionId, nodeId, false);
            if (t == null) return new CallResult("HTTP_ERROR", 401, null, 0, "Shiprocket refused the API user's email or password.", false, false);
            h.put("Authorization", "Bearer " + t);
            CallResult r = gateway.http(c, method, path, h, body, executionId, nodeId, executionId == null ? "ORDER_TEST" : "WORKFLOW", 1);
            if (r.status() == null || r.status() != 401) return r;
            t = shiprocketToken(c, executionId, nodeId, true);               // token expired: log in once more
            if (t == null) return r;
            h.put("Authorization", "Bearer " + t);
        }
        return gateway.http(c, method, path, h, body, executionId, nodeId, executionId == null ? "ORDER_TEST" : "WORKFLOW", 1);
    }

    /** Shiprocket tokens last 10 days: log in with the API user and keep the token for 9. */
    private String shiprocketToken(Connector c, UUID executionId, String nodeId, boolean fresh) {
        Token t = tokens.get(c.getId());
        Instant now = clock.instant();
        if (!fresh && t != null && t.expires().isAfter(now)) return t.value();
        if (c.getSecretCiphertext() == null) return null;
        Map<String, Object> cred = Json.map(cipher.decrypt(c.getSecretCiphertext()));
        CallResult r = gateway.http(c, "POST", "/auth/login", Map.of("Content-Type", "application/json"),
                Json.write(Map.of("email", Objects.toString(cred.get("email"), ""), "password", Objects.toString(cred.get("password"), ""))), executionId, nodeId, "AUTH", 1);
        String token = r.ok() ? str(path(r.body(), "token")) : null;
        if (token == null) { tokens.remove(c.getId()); return null; }
        tokens.put(c.getId(), new Token(token, now.plus(Duration.ofDays(9))));
        return token;
    }

    /** What went wrong, in words the owner can act on (never an exception name). */
    static String plainError(Kind k, CallResult r) {
        String sys = switch (k) { case SHOPIFY -> "Shopify"; case WOOCOMMERCE -> "your WooCommerce shop"; case SHIPROCKET -> "Shiprocket"; default -> "your system"; };
        if (r.status() != null && (r.status() == 401 || r.status() == 403))
            return k == Kind.SHIPROCKET ? "Shiprocket refused the API user's email or password." : sys.substring(0, 1).toUpperCase(Locale.ROOT) + sys.substring(1)
                    + " refused the key. Check you copied all of it and that it may read orders.";
        if (r.status() != null && r.status() == 429) return "Too many lookups just now. Wait a minute and try again.";
        if (r.status() != null && r.status() >= 500) return sys.substring(0, 1).toUpperCase(Locale.ROOT) + sys.substring(1) + " had a problem answering. Try again in a few minutes.";
        if ("TIMEOUT".equals(r.outcome())) return sys.substring(0, 1).toUpperCase(Locale.ROOT) + sys.substring(1) + " took too long to answer. Try again.";
        if ("BLOCKED".equals(r.outcome())) return "That address can't be used. Use your system's public https address.";
        return "We couldn't reach " + sys + ". Check the " + (k == Kind.SHOPIFY ? "store address" : k == Kind.SHIPROCKET ? "internet connection" : "web address") + " and try again.";
    }

    static String cleanOrder(String raw) {
        if (raw == null) return null;
        String s = raw.trim();
        if (s.toLowerCase(Locale.ROOT).startsWith("order")) s = s.substring(5).trim();
        if (s.startsWith("no.") || s.startsWith("No.")) s = s.substring(3).trim();
        s = s.replaceAll("\\s+", "");
        return s.matches("#?[A-Za-z0-9_\\-/]{1,40}") ? s : null;
    }

    static String shopName(String raw) {
        String s = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT).replaceFirst("^https?://", "").replaceAll("/.*$", "");
        if (s.endsWith(".myshopify.com")) s = s.substring(0, s.length() - ".myshopify.com".length());
        if (!SHOP.matcher(s).matches()) throw ApiException.badRequest("Enter your Shopify store address, e.g. mehatha-silk.myshopify.com.");
        return s;
    }

    static String siteUrl(String raw) {
        String s = raw == null ? "" : raw.trim().replaceAll("/+$", "");
        if (!s.matches("(?i)https?://.+")) s = "https://" + s;
        if (!s.toLowerCase(Locale.ROOT).startsWith("https://") || !s.matches("(?i)https://[a-z0-9.-]+\\.[a-z]{2,}(/[^\\s?#]*)?"))
            throw ApiException.badRequest("Enter your shop's web address, e.g. https://mehathasilk.com.");
        return s;
    }

    private static String host(String url) { return url.replaceFirst("(?i)^https://", "").replaceAll("/.*$", ""); }
    private static String enc(String s) { return URLEncoder.encode(s, StandardCharsets.UTF_8); }
    private static boolean blank(String s) { return s == null || s.isBlank(); }
    private static String capital(String s) { return s == null || s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1); }

    static String str(Object v) {
        if (v == null) return null;
        String s = String.valueOf(v).trim();
        return s.isEmpty() || "null".equals(s) ? null : (s.length() > 300 ? s.substring(0, 300) : s);
    }

    /** "orders.0.fulfillments.0.tracking_url" in parsed JSON. */
    static Object path(Object root, String p) {
        Object cur = root;
        for (String part : p.replace("[", ".").replace("]", "").split("\\.")) {
            if (part.isEmpty()) continue;
            if (cur instanceof Map<?, ?> m) cur = m.get(part);
            else if (cur instanceof List<?> l && part.chars().allMatch(Character::isDigit)) { int i = Integer.parseInt(part); cur = i < l.size() ? l.get(i) : null; }
            else return null;
        }
        return cur;
    }

    /** The first non-empty value under any of these keys, anywhere in the answer (systems nest them differently). */
    static String find(Object root, Set<String> keys) {
        Deque<Object> q = new ArrayDeque<>();
        q.add(root == null ? Map.of() : root);
        int seen = 0;
        while (!q.isEmpty() && seen++ < 2000) {
            Object o = q.poll();
            if (o instanceof Map<?, ?> m) {
                for (var e : m.entrySet()) if (keys.contains(String.valueOf(e.getKey())) && !(e.getValue() instanceof Map) && !(e.getValue() instanceof List) && str(e.getValue()) != null) return str(e.getValue());
                q.addAll(m.values());
            } else if (o instanceof List<?> l) q.addAll(l);
        }
        return null;
    }
    private static Object findValue(Object root, String key) {
        Deque<Object> q = new ArrayDeque<>(); q.add(root == null ? Map.of() : root); int seen = 0;
        while (!q.isEmpty() && seen++ < 2000) {
            Object o = q.poll();
            if (o instanceof Map<?, ?> m) { if (m.containsKey(key)) return m.get(key); q.addAll(m.values()); } else if (o instanceof List<?> l) q.addAll(l);
        }
        return null;
    }

    /** Every simple value with its path (first 80), so the owner can point at the status field of "Other software". */
    static Map<String, String> flatten(Object body) {
        Map<String, String> out = new LinkedHashMap<>();
        flatten("", body, out, 0);
        return out;
    }
    private static void flatten(String prefix, Object v, Map<String, String> out, int depth) {
        if (out.size() >= 80 || depth > 8) return;
        if (v instanceof Map<?, ?> m) { for (var e : m.entrySet()) flatten(prefix.isEmpty() ? String.valueOf(e.getKey()) : prefix + "." + e.getKey(), e.getValue(), out, depth + 1); }
        else if (v instanceof List<?> l) { for (int i = 0; i < Math.min(l.size(), 3); i++) flatten(prefix + "." + i, l.get(i), out, depth + 1); }
        else if (!prefix.isEmpty()) { String s = str(v); if (s != null) out.put(prefix.startsWith(".") ? prefix.substring(1) : prefix, s.length() > 120 ? s.substring(0, 120) : s); }
    }
}
