package com.exiwave.connect.messaging;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.business.BusinessMessenger;
import com.exiwave.connect.catalog.CatalogService;
import com.exiwave.connect.conversation.OwnerChats;
import com.exiwave.connect.domain.ApiCredential;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.ConnectEnums.BusinessStatus;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.integration.OutboundHttp;
import com.exiwave.connect.integration.SecretCipher;
import com.exiwave.connect.ops.ApiCredentialService;
import com.exiwave.connect.support.Json;
import com.exiwave.identity.PhoneNumbers;
import com.exiwave.identity.UserRepository;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Business Messaging API: a business's own software sends messages to its customers in ExiWave, and gets their replies.
 *
 * <ul>
 *   <li><b>Only opted-in customers.</b> A message reaches someone who wrote to the business in the last 24 hours, who
 *       linked their account for alerts, or who sent "ALLOW UPDATES" (and not "STOP UPDATES"). Everyone else — including
 *       phone numbers that aren't on ExiWave — gets the same NOT_ALLOWED, so the API can't be used to find out who uses
 *       ExiWave.</li>
 *   <li><b>Free within the plan.</b> The business must be verified with an active subscription; fair use is
 *       {@value #ORG_DAILY_LIMIT} messages a day per organization and {@value #CUSTOMER_DAILY_LIMIT} per customer.</li>
 *   <li><b>End-to-end encrypted.</b> The message is sealed to the customer's devices like any business message; ExiWave
 *       keeps only who/when/outcome.</li>
 *   <li><b>Replies on a webhook.</b> Customer messages, button taps and opt-in changes are POSTed to the organization's
 *       URL, signed {@code X-ExiWave-Signature: sha256=hex(HMAC-SHA256(secret, timestamp + "." + body))}.</li>
 * </ul>
 */
@Service
public class BusinessMessaging {
    private static final Logger log = LoggerFactory.getLogger(BusinessMessaging.class);
    public static final int ORG_DAILY_LIMIT = 10_000;
    public static final int CUSTOMER_DAILY_LIMIT = 20;
    public static final String TOKEN_PREFIX = "api:";

    public record Button(@NotBlank @Size(max = 40) String id, @NotBlank @Size(max = 40) String label) {}
    public record SendRequest(@NotBlank @Size(max = 31) String from, @NotBlank @Size(max = 20) String to, @Size(max = 2000) String text,
                              @Size(max = 3) List<@Valid Button> buttons, @Size(max = 64) String productId) {}
    public record SendResult(UUID messageId, String status, String detail) {}
    public record WebhookView(String url, boolean active, String lastStatus, Instant lastAt, String secret) {}
    public record WebhookRequest(@NotBlank @Size(max = 500) String url) {}

    private final ApiCredentialService credentials;
    private final ConnectRepositories.BusinessAccounts businesses;
    private final BusinessMessenger messenger;
    private final CatalogService catalog;
    private final UserRepository users;
    private final PhoneNumbers phones;
    private final NamedParameterJdbcTemplate jdbc;
    private final com.exiwave.connect.trust.TrustGate trust;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ConnectAccess access;
    private final SecretCipher cipher;
    private final OutboundHttp http;
    private final Clock clock;
    private final MeterRegistry metrics;
    private final org.springframework.transaction.support.TransactionTemplate tx;
    private final ExecutorService webhooks = Executors.newFixedThreadPool(2, r -> { Thread t = new Thread(r, "exi-org-webhook"); t.setDaemon(true); return t; });

    public BusinessMessaging(ApiCredentialService credentials, ConnectRepositories.BusinessAccounts businesses, BusinessMessenger messenger, CatalogService catalog,
                             UserRepository users, PhoneNumbers phones, NamedParameterJdbcTemplate jdbc, com.exiwave.connect.trust.TrustGate trust, RateLimiter rateLimiter,
                             AuditService audit, ConnectAccess access, SecretCipher cipher, OutboundHttp http, Clock clock, MeterRegistry metrics,
                             org.springframework.transaction.PlatformTransactionManager txManager) {
        this.credentials = credentials; this.businesses = businesses; this.messenger = messenger; this.catalog = catalog; this.users = users;
        this.phones = phones; this.jdbc = jdbc; this.trust = trust; this.rateLimiter = rateLimiter; this.audit = audit; this.access = access;
        this.cipher = cipher; this.http = http; this.clock = clock; this.metrics = metrics;
        this.tx = new org.springframework.transaction.support.TransactionTemplate(txManager);
    }

    // ------------------------------------------------------------------ sending

    /**
     * Deliberately NOT one big transaction: the audit log writes in its own transaction (REQUIRES_NEW), so a request that
     * held a connection for the whole call needed two at once — under load (more concurrent calls than half the pool)
     * every request waited on the pool and failed after 5 s. Each step below takes at most one connection at a time,
     * and only the encrypted send itself is transactional.
     */
    public SendResult send(String apiKey, String idempotencyKey, SendRequest req) {
        ApiCredential key = credentials.authenticate(apiKey);
        String idem = idempotencyKey == null || idempotencyKey.isBlank() ? null : idempotencyKey.trim();
        if (idem != null && !idem.matches("[A-Za-z0-9._:-]{1,100}")) throw ApiException.badRequest("Idempotency-Key: up to 100 letters, digits, . _ : -");
        if (idem != null) {
            SendResult seen = previous(key.getOrgId(), idem);
            if (seen != null) return seen;
        }
        String handle = req.from().trim().replaceFirst("^@", "");
        BusinessAccount b = businesses.findByHandleIgnoreCase(handle).filter(x -> x.getOrgId().equals(key.getOrgId()))
                .orElseThrow(() -> ApiException.notFound("Business account @" + handle + " in this API key's organization"));
        if (b.getStatus() != BusinessStatus.ACTIVE || !trust.canAnswer(b))
            throw ApiException.invalidState("@" + b.getHandle() + " must be verified with an active subscription to send messages.");
        String text = req.text() == null ? "" : req.text().trim();
        Map<String, Object> product = req.productId() == null || req.productId().isBlank() ? null : catalog.publishedItem(b.getOrgId(), req.productId().trim());
        if (req.productId() != null && !req.productId().isBlank() && product == null) throw ApiException.badRequest("productId: not a published item of this business.");
        if (text.isEmpty() && product == null) throw ApiException.badRequest("Send a text, a productId, or both.");
        List<Button> buttons = req.buttons() == null ? List.of() : req.buttons();
        for (Button bt : buttons) if (!bt.id().matches("[A-Za-z0-9_-]{1,40}")) throw ApiException.badRequest("Button ids: letters, digits, _ and - only.");
        if (!buttons.isEmpty() && text.isEmpty()) throw ApiException.badRequest("Buttons need a text to go with them.");

        Instant now = clock.instant();
        UUID customer = resolve(req.to());
        UUID messageId = UUID.randomUUID();
        // Claim the Idempotency-Key before sending, so two concurrent calls with the same key can never both send.
        if (idem != null && jdbc.update("insert into connect_api_message (id, org_id, business_account_id, api_key_id, idempotency_key, status, created_at) "
                + "values (:id, :o, :b, :k, :i, 'PENDING', :t) on conflict do nothing",
                params("id", messageId, "o", key.getOrgId(), "b", b.getId(), "k", key.getId(), "i", idem, "t", Timestamp.from(now))) == 0) {
            SendResult seen = previous(key.getOrgId(), idem);
            if (seen != null) return seen;
        }
        String status;
        try {
            status = deliver(key, b, customer, text, product, buttons, messageId, now);
        } catch (RuntimeException e) {
            if (idem != null) jdbc.update("delete from connect_api_message where id = :id and status = 'PENDING'", Map.of("id", messageId));   // let a retry try again
            throw e;
        }
        if (idem != null) jdbc.update("update connect_api_message set status = :s, customer_user_id = :c where id = :id",
                params("s", status, "c", "SENT".equals(status) ? customer : null, "id", messageId));
        else jdbc.update("insert into connect_api_message (id, org_id, business_account_id, customer_user_id, api_key_id, idempotency_key, status, created_at) "
                        + "values (:id, :o, :b, :c, :k, null, :s, :t)",
                params("id", messageId, "o", key.getOrgId(), "b", b.getId(), "c", "SENT".equals(status) ? customer : null, "k", key.getId(), "s", status, "t", Timestamp.from(now)));
        metrics.counter("exiwave.connect.api_message", "status", status).increment();
        audit.recordOrg(key.getOrgId(), null, null, "API_MESSAGE", "business_account", b.getId().toString(), "SENT".equals(status) ? "SUCCESS" : "DENIED", status);
        String detail = switch (status) {
            case "SENT" -> "Delivered to the customer's ExiWave app.";
            case "NO_DEVICES" -> "The customer has no device that can receive messages right now.";
            default -> "Not sent: the customer hasn't opted in to messages from @" + b.getHandle()
                    + " (they can send ALLOW UPDATES in your chat, link their account, or write to you — then you can answer within 24 hours).";
        };
        return new SendResult(messageId, status, detail);
    }

    /** The earlier answer for this Idempotency-Key, or null. A call still in flight answers PENDING. */
    private SendResult previous(UUID orgId, String idem) {
        List<SendResult> seen = jdbc.query("select id, status from connect_api_message where org_id = :o and idempotency_key = :k", Map.of("o", orgId, "k", idem),
                (rs, i) -> new SendResult(rs.getObject(1, UUID.class), rs.getString(2), "PENDING".equals(rs.getString(2))
                        ? "A message with this Idempotency-Key is being sent right now." : "Already sent with this Idempotency-Key."));
        return seen.isEmpty() ? null : seen.get(0);
    }

    private String deliver(ApiCredential key, BusinessAccount b, UUID customer, String text, Map<String, Object> product, List<Button> buttons, UUID messageId, Instant now) {
        rateLimiter.check("connect:apimsg:org:" + key.getOrgId(), ORG_DAILY_LIMIT, Duration.ofDays(1));
        String status;
        // Opt-in is ExiWave's rule, not the customer's privacy setting: even someone who accepts messages from anyone only
        // gets a business's API messages after they asked for them (or wrote in the last 24 hours, or linked their account).
        if (customer != null && (stoppedUpdates(b.getId(), customer) || !optedIn(b.getId(), customer, now))) customer = null;
        if (customer == null) status = "NOT_ALLOWED";
        else if (!rateLimiter.tryAcquire("connect:apimsg:cust:" + b.getId() + ":" + customer, CUSTOMER_DAILY_LIMIT, Duration.ofDays(1))) {
            throw new ApiException(ErrorCode.RATE_LIMITED, "This customer already got " + CUSTOMER_DAILY_LIMIT + " messages from @" + b.getHandle() + " today.");
        } else {
            List<Map<String, Object>> bodies = new ArrayList<>();
            if (product != null) bodies.add(OwnerChats.card(product));
            if (!text.isEmpty()) bodies.add(buttons.isEmpty() ? textBody(text) : buttonsBody(text, buttons, messageId));
            // the product card and the text go together or not at all
            UUID to = customer;
            BusinessMessenger.Outcome o = tx.execute(t -> messenger.send(messenger.agent(b), to, bodies));
            status = o.name();
        }
        return status;
    }

    private boolean optedIn(UUID businessId, UUID customer, Instant now) {
        Boolean ok = jdbc.queryForObject("select exists (select 1 from business_customer where business_account_id = :b and customer_user_id = :c "
                + "and (last_inbound_at > :since or updates_opted_in_at is not null)) "
                + "or exists (select 1 from customer_link where business_account_id = :b and user_id = :c and status = 'ACTIVE')",
                params("b", businessId, "c", customer, "since", Timestamp.from(now.minus(com.exiwave.connect.conversation.BusinessChatRuntime.REPLY_WINDOW))), Boolean.class);
        return Boolean.TRUE.equals(ok);
    }

    private boolean stoppedUpdates(UUID businessId, UUID customer) {
        Boolean stopped = jdbc.queryForObject("select exists (select 1 from business_customer where business_account_id = :b and customer_user_id = :c "
                + "and updates_opted_out_at is not null and (updates_opted_in_at is null or updates_opted_in_at < updates_opted_out_at))", Map.of("b", businessId, "c", customer), Boolean.class);
        return Boolean.TRUE.equals(stopped);
    }

    /** Phone number → the customer, or null (never says whether a number is on ExiWave). */
    private UUID resolve(String to) {
        try {
            String e164 = phones.normalize(to.trim()).e164();
            return users.findByPhoneHash(phones.hash(e164)).filter(u -> u.getState() == com.exiwave.identity.UserState.ACTIVE).map(u -> u.getId()).orElse(null);
        } catch (RuntimeException e) {
            throw ApiException.badRequest("to: a phone number in international format, e.g. +919876543210");
        }
    }

    static Map<String, Object> textBody(String text) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("text", text);
        return m;
    }

    static Map<String, Object> buttonsBody(String text, List<Button> buttons, UUID messageId) {
        StringBuilder fallback = new StringBuilder(text).append("\n");
        for (int i = 0; i < buttons.size(); i++) fallback.append("\n").append(i + 1).append(". ").append(buttons.get(i).label());
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("text", text);
        payload.put("buttons", buttons.stream().map(x -> Map.of("id", x.id(), "label", x.label())).toList());
        payload.put("token", TOKEN_PREFIX + messageId);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("kind", "bbuttons");
        m.put("text", fallback.toString());
        m.put("bbuttons", payload);
        return m;
    }

    // ------------------------------------------------------------------ opt-in

    public static final Set<String> ALLOW = Set.of("allow updates", "start updates", "updates on");
    public static final Set<String> STOP = Set.of("stop updates", "updates off", "unsubscribe");

    public static String command(String text) {
        if (text == null) return null;
        String t = text.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N} ]", " ").replaceAll("\\s+", " ").trim();
        return ALLOW.contains(t) ? "ALLOW" : STOP.contains(t) ? "STOP" : null;
    }

    /** Records the customer's choice and returns the confirmation they see. */
    @Transactional
    public String optIn(BusinessAccount b, UUID customer, boolean allow) {
        Instant now = clock.instant();
        jdbc.update("insert into business_customer (business_account_id, customer_user_id, first_inbound_at, last_inbound_at) values (:b, :c, :t, :t) "
                + "on conflict (business_account_id, customer_user_id) do nothing", params("b", b.getId(), "c", customer, "t", Timestamp.from(now)));
        jdbc.update("update business_customer set " + (allow ? "updates_opted_in_at" : "updates_opted_out_at") + " = :t where business_account_id = :b and customer_user_id = :c",
                params("b", b.getId(), "c", customer, "t", Timestamp.from(now)));
        event(b.getOrgId(), allow ? "customer.opted_in" : "customer.opted_out", b, customer, Map.of());
        return allow ? "Done! " + b.getDisplayName() + " can now send you updates here (like order and appointment updates). Send STOP UPDATES any time to stop them."
                : "Done — " + b.getDisplayName() + " won't send you updates any more. You can still chat with them, and send ALLOW UPDATES to turn updates back on.";
    }

    // ------------------------------------------------------------------ webhook (replies, taps, opt-ins → the business's server)

    @Transactional(readOnly = true)
    public WebhookView webhook(AuthenticatedUser me, UUID orgId) {
        access.require(me, orgId, Permission.APIKEY_MANAGE);
        return jdbc.query("select url, active, last_status, last_at from connect_org_webhook where org_id = :o", Map.of("o", orgId),
                rs -> rs.next() ? new WebhookView(rs.getString(1), rs.getBoolean(2), rs.getString(3), rs.getTimestamp(4) == null ? null : rs.getTimestamp(4).toInstant(), null) : null);
    }

    /** Saves the URL and returns a fresh signing secret (shown once). */
    @Transactional
    public WebhookView saveWebhook(AuthenticatedUser me, UUID orgId, WebhookRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.APIKEY_MANAGE);
        String url = req.url().trim();
        try { http.validate(url); } catch (OutboundHttp.BlockedException e) { throw ApiException.badRequest("Webhook URL: " + e.getMessage()); }
        String secret = "whsec_" + Hashing.randomToken(24);
        Instant now = clock.instant();
        jdbc.update("insert into connect_org_webhook (org_id, url, secret_enc, active, created_at, updated_at) values (:o, :u, :s, true, :t, :t) "
                + "on conflict (org_id) do update set url = excluded.url, secret_enc = excluded.secret_enc, active = true, updated_at = excluded.updated_at",
                params("o", ctx.orgId(), "u", url, "s", cipher.encrypt(secret), "t", Timestamp.from(now)));
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "MESSAGE_WEBHOOK_SAVED", "organization", orgId.toString(), "SUCCESS", url.replaceAll("\\?.*", ""));
        return new WebhookView(url, true, null, null, secret);
    }

    @Transactional
    public void deleteWebhook(AuthenticatedUser me, UUID orgId) {
        access.require(me, orgId, Permission.APIKEY_MANAGE);
        jdbc.update("delete from connect_org_webhook where org_id = :o", Map.of("o", orgId));
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "MESSAGE_WEBHOOK_DELETED", "organization", orgId.toString(), "SUCCESS", null);
    }

    /** Sends a "ping" event now and reports what the server answered. */
    public WebhookView testWebhook(AuthenticatedUser me, UUID orgId) {
        access.require(me, orgId, Permission.APIKEY_MANAGE);
        Target t = target(orgId);
        if (t == null) throw ApiException.invalidState("Add your webhook URL first.");
        Map<String, Object> ev = envelope("ping", Map.of("message", "Hello from ExiWave — your webhook works."));
        String status = deliver(t, ev);
        return new WebhookView(t.url, true, status, clock.instant(), null);
    }

    record Target(UUID orgId, String url, String secret) {}

    private Target target(UUID orgId) {
        return jdbc.query("select url, secret_enc from connect_org_webhook where org_id = :o and active", Map.of("o", orgId),
                rs -> rs.next() ? new Target(orgId, rs.getString(1), cipher.decrypt(rs.getString(2))) : null);
    }

    /** Queues an event for the organization's webhook (if it has one). Never blocks or fails the chat. */
    public void event(UUID orgId, String type, BusinessAccount b, UUID customer, Map<String, Object> data) {
        Target t;
        try { t = target(orgId); } catch (RuntimeException e) { return; }
        if (t == null) return;
        Map<String, Object> d = new LinkedHashMap<>(data);
        d.put("business", "@" + b.getHandle());
        d.put("customer", customerRef(b, customer));
        Map<String, Object> ev = envelope(type, d);
        Runnable send = () -> webhooks.submit(() -> {
            for (int attempt = 0; attempt < 3; attempt++) {
                String st = deliver(t, ev);
                if (st.startsWith("2")) return;
                try { Thread.sleep(attempt == 0 ? 2_000 : 10_000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); return; }
            }
        });
        // 23 Dec (workflow audit F10): only once the chat turn is saved — a turn that rolls back notifies nobody
        if (org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
            org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(new org.springframework.transaction.support.TransactionSynchronization() {
                @Override public void afterCommit() { send.run(); }
            });
        } else send.run();
    }

    /** The customer as the business knows them: their phone number (the business messages them by it). */
    private Map<String, Object> customerRef(BusinessAccount b, UUID customer) {
        Map<String, Object> m = new LinkedHashMap<>();
        users.findById(customer).ifPresent(u -> {
            m.put("phone", u.getPhoneE164());
            if (u.getDisplayName() != null) m.put("name", u.getDisplayName());
        });
        return m;
    }

    private Map<String, Object> envelope(String type, Map<String, Object> data) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("id", "evt_" + UUID.randomUUID().toString().replace("-", ""));
        ev.put("type", type);
        ev.put("createdAt", clock.instant().toString());
        ev.put("data", data);
        return ev;
    }

    private String deliver(Target t, Map<String, Object> ev) {
        String body = Json.write(ev);
        long ts = clock.instant().getEpochSecond();
        String sig = "sha256=" + Hashing.hmacSha256Hex(t.secret(), ts + "." + body);
        OutboundHttp.Result r = http.send(new OutboundHttp.Request("POST", t.url(),
                Map.of("Content-Type", "application/json", "X-ExiWave-Signature", sig, "X-ExiWave-Timestamp", String.valueOf(ts), "X-ExiWave-Event-Id", String.valueOf(ev.get("id"))), body));
        String status = r.status() != null ? String.valueOf(r.status()) : r.outcome();
        try {
            jdbc.update("update connect_org_webhook set last_status = :s, last_at = :t where org_id = :o", params("s", status, "t", Timestamp.from(clock.instant()), "o", t.orgId()));
        } catch (RuntimeException e) { log.debug("webhook status not saved"); }
        metrics.counter("exiwave.connect.org_webhook", "ok", String.valueOf(r.ok())).increment();
        return status;
    }

    private static Map<String, Object> params(Object... kv) {
        Map<String, Object> m = new HashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }
}
