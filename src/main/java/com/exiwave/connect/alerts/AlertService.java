package com.exiwave.connect.alerts;

import com.exiwave.common.api.PageResponse;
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
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.engine.ExecutionContext;
import com.exiwave.connect.engine.NodeFailure;
import com.exiwave.connect.engine.NodeHandlers.NodeResult;
import com.exiwave.connect.integration.SecretCipher;
import com.exiwave.connect.ops.ApiCredentialService;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.workflow.Templates;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Milestone 6: security / fraud alerts to linked customers.
 *
 * <ol>
 *   <li>The business gives its customer a one-time code (console or public API). The customer sends
 *       {@code LINK ABCD-2345} in the chat with the business account; their ExiWave account is now linked to the
 *       business's customer number. {@code STOP ALERTS} unlinks.</li>
 *   <li>A workflow (typically started by a signed webhook from the business's fraud system, with rules as
 *       conditions) runs a <b>Send Security Alert</b> step: the alert lands in the customer's chat, end-to-end sealed
 *       to their devices, optionally with "Was this you?" buttons.</li>
 *   <li>"No" opens a HIGH priority task for the business's team; the answer is visible in the console and over the
 *       public API. Alerts never ask for OTPs, PINs or passwords — the validator refuses such text.</li>
 * </ol>
 */
@Service
public class AlertService {
    public static final Duration CODE_TTL = Duration.ofMinutes(15);
    public static final Duration ALERT_TTL = Duration.ofHours(24);
    public static final int ALERTS_PER_HOUR = 10;
    private static final String ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final Pattern LINK = Pattern.compile("(?i)^\\s*link\\s+([A-Z0-9]{4})-?([A-Z0-9]{4})\\s*$");
    private static final Pattern STOP = Pattern.compile("(?i)^\\s*stop\\s+alerts?\\s*$");
    private static final Pattern CHOICE = Pattern.compile("^ax_([0-9a-f]{32})_([yn])$");
    private static final Pattern REF = Pattern.compile("[A-Za-z0-9._:@-]{1,120}");
    private static final SecureRandom RANDOM = new SecureRandom();

    public record IssueCode(UUID businessAccountId, String businessHandle, @NotBlank @Size(max = 120) String customerRef) {}
    public record LinkCode(String code, Instant expiresAt, String chatText, String deepLink) {}
    public record LinkView(UUID id, UUID businessAccountId, String externalRef, String customerName, String status, Instant createdAt, Instant revokedAt, String revokedBy) {}
    public record AlertView(UUID id, UUID businessAccountId, String externalRef, String eventRef, String severity, String title, String status, String notDeliveredReason,
                            boolean askConfirmation, Instant createdAt, Instant responseAt, UUID taskId, UUID executionId) {}

    private final ConnectRepositories.CustomerLinks links;
    private final ConnectRepositories.SecurityAlerts alerts;
    private final ConnectRepositories.BusinessAccounts businesses;
    private final ConnectRepositories.Tasks tasks;
    private final BusinessMessenger messenger;
    private final ApiCredentialService credentials;
    private final ConnectAccess access;
    private final SecretCipher cipher;
    private final RateLimiter rateLimiter;
    private final NamedParameterJdbcTemplate jdbc;
    private final com.exiwave.identity.UserRepository users;
    private final AuditService audit;
    private final Clock clock;
    private final MeterRegistry metrics;

    public AlertService(ConnectRepositories.CustomerLinks links, ConnectRepositories.SecurityAlerts alerts, ConnectRepositories.BusinessAccounts businesses,
                        ConnectRepositories.Tasks tasks, BusinessMessenger messenger, ApiCredentialService credentials, ConnectAccess access, SecretCipher cipher,
                        RateLimiter rateLimiter, NamedParameterJdbcTemplate jdbc, com.exiwave.identity.UserRepository users, AuditService audit, Clock clock,
                        MeterRegistry metrics) {
        this.links = links;
        this.alerts = alerts;
        this.businesses = businesses;
        this.tasks = tasks;
        this.messenger = messenger;
        this.credentials = credentials;
        this.access = access;
        this.cipher = cipher;
        this.rateLimiter = rateLimiter;
        this.jdbc = jdbc;
        this.users = users;
        this.audit = audit;
        this.clock = clock;
        this.metrics = metrics;
    }

    // ------------------------------------------------------------------ link codes

    @Transactional
    public LinkCode issueFromConsole(AuthenticatedUser me, UUID orgId, IssueCode req) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        LinkCode c = issue(ctx.orgId(), business(ctx.orgId(), req), req.customerRef());
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CUSTOMER_LINK_CODE_ISSUED", "customer_ref", req.customerRef().trim(), "SUCCESS", "console");
        return c;
    }

    /** For the business's own systems (API key): issue a code to show in its app, website or SMS. */
    @Transactional(noRollbackFor = ApiException.class)
    public LinkCode issueFromApi(String apiKey, IssueCode req) {
        ApiCredential key = credentials.authenticate(apiKey);
        LinkCode c = issue(key.getOrgId(), business(key.getOrgId(), req), req.customerRef());
        audit.recordOrg(key.getOrgId(), null, null, "CUSTOMER_LINK_CODE_ISSUED", "customer_ref", req.customerRef().trim(), "SUCCESS", "api");
        return c;
    }

    private BusinessAccount business(UUID orgId, IssueCode req) {
        Optional<BusinessAccount> b = req.businessAccountId() != null ? businesses.findByIdAndOrgId(req.businessAccountId(), orgId)
                : req.businessHandle() == null ? Optional.empty() : businesses.findByHandleIgnoreCase(req.businessHandle().replaceFirst("^@", "")).filter(x -> x.getOrgId().equals(orgId));
        return b.orElseThrow(() -> ApiException.notFound("Business account"));
    }

    private LinkCode issue(UUID orgId, BusinessAccount b, String customerRef) {
        String ref = customerRef.trim();
        if (!REF.matcher(ref).matches()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "The customer number may use letters, digits and . _ : @ - (max 120).");
        if (b.getStatus() != BusinessStatus.ACTIVE) throw ApiException.invalidState("The business account is not active.");
        rateLimiter.check("connect:linkcode:" + orgId, 600, Duration.ofMinutes(1));
        StringBuilder raw = new StringBuilder();
        for (int i = 0; i < 8; i++) raw.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        String code = raw.substring(0, 4) + "-" + raw.substring(4);
        Instant now = clock.instant();
        Instant exp = now.plus(CODE_TTL);
        jdbc.update("insert into customer_link_code (code_hash, org_id, business_account_id, external_ref, created_at, expires_at) values (:h, :o, :b, :r, :now, :exp)",
                Map.of("h", Hashing.sha256Hex(raw.toString()), "o", orgId, "b", b.getId(), "r", ref, "now", Timestamp.from(now), "exp", Timestamp.from(exp)));
        return new LinkCode(code, exp, "LINK " + code, "exiwave://b/" + b.getHandle() + "?link=" + code);
    }

    // ------------------------------------------------------------------ in the chat (called by the business chat runtime)

    /** Handles LINK / STOP ALERTS / alert answers. Returns the reply, or null when the message is not for alerts. */
    @Transactional
    public String handleChat(BusinessAccount b, UUID customer, String text, String choice) {
        if (choice != null) {
            Matcher m = CHOICE.matcher(choice);
            return m.matches() ? answer(b, customer, uuid(m.group(1)), "y".equals(m.group(2))) : null;
        }
        if (text == null) return null;
        Matcher l = LINK.matcher(text);
        if (l.matches()) return redeem(b, customer, (l.group(1) + l.group(2)).toUpperCase(Locale.ROOT));
        if (STOP.matcher(text).matches()) return stop(b, customer);
        return null;
    }

    private String redeem(BusinessAccount b, UUID customer, String raw) {
        if (!rateLimiter.tryAcquire("connect:link:" + customer, 5, Duration.ofMinutes(15))) return "Too many attempts. Please wait 15 minutes and try again.";
        Instant now = clock.instant();
        List<Map<String, Object>> rows = jdbc.queryForList("update customer_link_code set used_at = :now where code_hash = :h and business_account_id = :b and used_at is null and expires_at > :now "
                + "returning org_id, external_ref", Map.of("now", Timestamp.from(now), "h", Hashing.sha256Hex(raw), "b", b.getId()));
        if (rows.isEmpty()) {
            metrics.counter("exiwave.connect.alerts.link", "outcome", "invalid").increment();
            return "That code is not valid or has expired. Ask " + b.getDisplayName() + " for a new one.";
        }
        String ref = String.valueOf(rows.get(0).get("external_ref"));
        Optional<CustomerLink> existing = links.findActive(b.getId(), ref);
        if (existing.isPresent() && existing.get().getUserId().equals(customer)) return "Your account is already linked. You'll get security alerts from " + b.getDisplayName() + " here.";
        // A customer number belongs to one ExiWave account at a time: linking again moves it (the code proves the bank chose so).
        existing.ifPresent(x -> links.saveAndFlush(x.revoke("ORGANIZATION", now)));
        CustomerLink link = links.save(new CustomerLink(b.getOrgId(), b.getId(), ref, customer, now));
        audit.recordOrg(b.getOrgId(), customer, null, "CUSTOMER_LINKED", "customer_link", link.getId().toString(), "SUCCESS", null);
        metrics.counter("exiwave.connect.alerts.link", "outcome", "linked").increment();
        return "Linked. You'll get security alerts from " + b.getDisplayName() + " in this chat. " + b.getDisplayName()
                + " will never ask you for an OTP, PIN or password here. Send STOP ALERTS to unlink.";
    }

    private String stop(BusinessAccount b, UUID customer) {
        List<CustomerLink> mine = links.findActiveForUser(b.getId(), customer);
        if (mine.isEmpty()) return "You don't get alerts from " + b.getDisplayName() + " here.";
        Instant now = clock.instant();
        mine.forEach(l -> { links.save(l.revoke("CUSTOMER", now)); audit.recordOrg(b.getOrgId(), customer, null, "CUSTOMER_UNLINKED", "customer_link", l.getId().toString(), "SUCCESS", "customer"); });
        return "Done — you won't get security alerts from " + b.getDisplayName() + " here any more.";
    }

    private String answer(BusinessAccount b, UUID customer, UUID alertId, boolean yes) {
        SecurityAlert a = alertId == null ? null : alerts.findById(alertId).orElse(null);
        if (a == null || !a.getBusinessAccountId().equals(b.getId()) || !customer.equals(a.getUserId())) return "This alert could not be found.";
        if ("EXPIRED".equals(a.getStatus())) return "This alert has expired. If something looks wrong, contact " + b.getDisplayName() + " through its official channels.";
        if (!"SENT".equals(a.getStatus())) return "You already answered this alert. Thank you.";
        Instant now = clock.instant();
        a.setStatus(yes ? "CONFIRMED" : "DENIED").setResponseAt(now);
        if (!yes) {
            ConnectTask t = tasks.save(ConnectTask.create().setOrgId(a.getOrgId()).setKind(TaskKind.SUPPORT_TICKET).setTitle(cut("Customer says it wasn't them: " + a.getTitle(), 200))
                    .setDetails(cut("Customer " + a.getExternalRef() + (a.getEventRef() == null ? "" : ", event " + a.getEventRef())
                            + " answered NO to the alert. Contact them through the business chat (Conversations) or your usual channel.", 2000))
                    .setPriority("HIGH").setStatus(TaskStatus.OPEN).setExecutionId(a.getExecutionId()).setCreatedAt(now).setUpdatedAt(now));
            a.setTaskId(t.getId());
        }
        alerts.save(a);
        audit.recordOrg(a.getOrgId(), customer, null, yes ? "ALERT_CONFIRMED" : "ALERT_DENIED", "security_alert", a.getId().toString(), "SUCCESS", null);
        metrics.counter("exiwave.connect.alerts.answer", "answer", yes ? "yes" : "no").increment();
        return yes ? "Thanks for confirming."
                : "Thanks for telling us. " + b.getDisplayName() + "'s team has been alerted and will contact you. Never share an OTP, PIN or password with anyone — "
                + b.getDisplayName() + " will never ask for them.";
    }

    // ------------------------------------------------------------------ the workflow step

    /** "Send Security Alert" (batch engine). Idempotent per execution and step. */
    public NodeResult send(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        Map<String, Object> c = node.cfg();
        Optional<SecurityAlert> prior = alerts.findByExecutionIdAndNodeId(ctx.executionId(), node.id());
        if (prior.isPresent()) return result(prior.get());
        UUID bizId = uuid(String.valueOf(c.get("businessAccountId")));
        BusinessAccount b = bizId == null ? null : businesses.findByIdAndOrgId(bizId, ctx.orgId()).orElse(null);
        if (b == null) throw new NodeFailure("INVALID_CONFIG", "The business account of this alert does not exist.", false);
        String ref = Objects.toString(Templates.str(c.get("customerRef"), vars), "").trim();
        if (!REF.matcher(ref).matches()) throw new NodeFailure("INVALID_INPUT", "The customer number is missing or invalid.", false);
        String title = cut(Objects.toString(Templates.str(c.get("title"), vars), "").trim(), 120);
        String message = cut(Objects.toString(Templates.interpolate(String.valueOf(c.getOrDefault("message", "")), vars), "").trim(), 1500);
        if (title.isBlank() || message.isBlank()) throw new NodeFailure("INVALID_CONFIG", "The alert needs a title and a message.", false);
        String severity = List.of("LOW", "MEDIUM", "HIGH", "CRITICAL").contains(String.valueOf(c.get("severity"))) ? String.valueOf(c.get("severity")) : "MEDIUM";
        boolean ask = Boolean.TRUE.equals(c.get("askConfirmation")) || "true".equals(String.valueOf(c.get("askConfirmation")));
        String eventRef = c.get("eventRef") == null ? null : cut(Objects.toString(Templates.str(c.get("eventRef"), vars), ""), 120);
        if (ctx.dryRun()) return new NodeResult("sent", Map.of("simulated", true, "note", "Test run — no alert sent.", "title", title));

        Instant now = clock.instant();
        SecurityAlert a = SecurityAlert.create().setOrgId(ctx.orgId()).setBusinessAccountId(b.getId()).setExternalRef(ref).setEventRef(eventRef == null || eventRef.isBlank() ? null : eventRef)
                .setSeverity(severity).setTitle(title).setBodyEnc(cipher.encrypt(message)).setAskConfirmation(ask).setExecutionId(ctx.executionId()).setNodeId(node.id())
                .setCreatedAt(now).setExpiresAt(now.plus(ALERT_TTL));
        CustomerLink link = links.findActive(b.getId(), ref).orElse(null);
        String reason = link == null ? "NOT_LINKED" : b.getStatus() != BusinessStatus.ACTIVE ? "BUSINESS_INACTIVE"
                : alerts.countRecent(link.getUserId(), b.getId(), now.minus(Duration.ofHours(1))) >= ALERTS_PER_HOUR ? "RATE_LIMITED" : null;
        if (link != null) a.setLinkId(link.getId()).setUserId(link.getUserId());
        if (reason == null) {
            BusinessMessenger.Outcome o = messenger.send(messenger.agent(b), link.getUserId(), List.of(body(a, b, message)));
            if (o != BusinessMessenger.Outcome.SENT) reason = o == BusinessMessenger.Outcome.NOT_ALLOWED ? "NOT_ALLOWED" : "NO_DEVICES";
        }
        a.setStatus(reason == null ? "SENT" : "NOT_DELIVERED").setNotDeliveredReason(reason);
        try {
            alerts.saveAndFlush(a);
        } catch (DataIntegrityViolationException e) {
            return result(alerts.findByExecutionIdAndNodeId(ctx.executionId(), node.id()).orElseThrow(() -> e));
        }
        metrics.counter("exiwave.connect.alerts.sent", "status", a.getStatus(), "severity", severity).increment();
        return result(a);
    }

    private static NodeResult result(SecurityAlert a) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("alertId", a.getId().toString());
        out.put("status", a.getStatus());
        if (a.getNotDeliveredReason() != null) out.put("reason", a.getNotDeliveredReason());
        return new NodeResult("SENT".equals(a.getStatus()) || "CONFIRMED".equals(a.getStatus()) || "DENIED".equals(a.getStatus()) ? "sent" : "not_delivered", out);
    }

    /** The chat message: severity marker, the text, the safety line and (optionally) the Yes / No buttons. */
    static Map<String, Object> body(SecurityAlert a, BusinessAccount b, String message) {
        String icon = switch (a.getSeverity()) { case "CRITICAL" -> "🚨"; case "HIGH" -> "⚠️"; default -> "🔔"; };
        String text = icon + " " + a.getTitle() + "\n" + message + "\n\n" + b.getDisplayName() + " will never ask for your OTP, PIN or password.";
        Map<String, Object> m = new LinkedHashMap<>();
        if (!a.isAskConfirmation()) { m.put("text", text); return m; }
        String hex = a.getId().toString().replace("-", "");
        List<Map<String, Object>> buttons = List.of(Map.of("id", "ax_" + hex + "_y", "label", "Yes, it was me"), Map.of("id", "ax_" + hex + "_n", "label", "No, it wasn't me"));
        m.put("kind", "bbuttons");
        m.put("text", text + "\n\nWas this you?\n1. Yes, it was me\n2. No, it wasn't me");
        m.put("bbuttons", Map.of("text", text + "\n\nWas this you?", "buttons", buttons, "token", "alert:" + hex));
        return m;
    }

    // ------------------------------------------------------------------ console + API reads

    @Transactional(readOnly = true)
    public PageResponse<AlertView> list(AuthenticatedUser me, UUID orgId, String status, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        var p = alerts.findAll((r, q, cb) -> status == null || status.isBlank() ? cb.equal(r.get("orgId"), ctx.orgId())
                : cb.and(cb.equal(r.get("orgId"), ctx.orgId()), cb.equal(r.get("status"), status)), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "createdAt")));
        return PageResponse.from(p, AlertService::view);
    }

    @Transactional(noRollbackFor = ApiException.class, readOnly = true)
    public AlertView getFromApi(String apiKey, UUID id) {
        ApiCredential key = credentials.authenticate(apiKey);
        return view(alerts.findByIdAndOrgId(id, key.getOrgId()).orElseThrow(() -> ApiException.notFound("Alert")));
    }

    @Transactional(readOnly = true)
    public PageResponse<LinkView> links(AuthenticatedUser me, UUID orgId, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        var p = links.findAll((r, q, cb) -> cb.equal(r.get("orgId"), ctx.orgId()), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "createdAt")));
        Map<UUID, String> names = new HashMap<>();
        users.findAllById(p.getContent().stream().map(CustomerLink::getUserId).distinct().toList()).forEach(u -> names.put(u.getId(), u.getDisplayName()));
        return PageResponse.from(p, l -> new LinkView(l.getId(), l.getBusinessAccountId(), l.getExternalRef(), names.get(l.getUserId()), l.getStatus(), l.getCreatedAt(), l.getRevokedAt(), l.getRevokedBy()));
    }

    @Transactional
    public void revoke(AuthenticatedUser me, UUID orgId, UUID linkId) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        CustomerLink l = links.findByIdAndOrgId(linkId, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Link"));
        if (!l.isActive()) return;
        links.save(l.revoke("ORGANIZATION", clock.instant()));
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CUSTOMER_UNLINKED", "customer_link", linkId.toString(), "SUCCESS", "organization");
    }

    /** True when the customer linked their account at this business (alerts opted in). */
    public boolean linked(UUID businessUserId, UUID customerId) {
        Boolean b = jdbc.queryForObject("select exists (select 1 from customer_link l join business_account b on b.id = l.business_account_id "
                + "where b.user_id = :biz and l.user_id = :c and l.status = 'ACTIVE')", Map.of("biz", businessUserId, "c", customerId), Boolean.class);
        return Boolean.TRUE.equals(b);
    }

    @Scheduled(fixedDelayString = "PT5M", initialDelayString = "PT2M")
    @Transactional
    public void expire() {
        Instant now = clock.instant();
        for (UUID id : alerts.findExpired(now, PageRequest.of(0, 500))) alerts.findById(id).ifPresent(a -> alerts.save(a.setStatus("EXPIRED")));
        jdbc.update("delete from customer_link_code where expires_at < :cut", Map.of("cut", Timestamp.from(now.minus(Duration.ofDays(1)))));
    }

    private static AlertView view(SecurityAlert a) {
        return new AlertView(a.getId(), a.getBusinessAccountId(), a.getExternalRef(), a.getEventRef(), a.getSeverity(), a.getTitle(), a.getStatus(), a.getNotDeliveredReason(),
                a.isAskConfirmation(), a.getCreatedAt(), a.getResponseAt(), a.getTaskId(), a.getExecutionId());
    }

    private static UUID uuid(String hexOrUuid) {
        try {
            String s = hexOrUuid.length() == 32 ? hexOrUuid.replaceFirst("(\\p{XDigit}{8})(\\p{XDigit}{4})(\\p{XDigit}{4})(\\p{XDigit}{4})(\\p{XDigit}+)", "$1-$2-$3-$4-$5") : hexOrUuid;
            return UUID.fromString(s);
        } catch (RuntimeException e) { return null; }
    }

    private static String cut(String s, int n) { return s == null ? null : s.length() <= n ? s : s.substring(0, n); }
}
