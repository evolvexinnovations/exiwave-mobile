package com.exiwave.it;

import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.mail.EmailConfig;
import com.exiwave.common.mail.EmailSender;
import com.exiwave.connect.business.AgentKeyMaterial;
import com.exiwave.connect.business.X3dh;
import com.exiwave.connect.conversation.BusinessChatRuntime;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.exiwave.connect.trust.BusinessVerificationService;
import com.exiwave.connect.trust.PlanService;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * Business category ticks + paid plans, end to end (gate ON): a business can't publish or answer until an ExiWave
 * reviewer approved its verification (work email + documents + automatic fraud checks) AND a plan was paid through
 * Razorpay (a local stand-in for the Orders API; real signature maths). Covers fraud findings, conflict of interest,
 * payment signature / webhook / idempotency / amount tampering, plan expiry pausing chats, and customer reports.
 */
@TestPropertySource(properties = {"exiwave.mail.provider=memory", "exiwave.connect.trust.enforce=true",
        "exiwave.connect.trust.razorpay.key-id=rzp_test_local", "exiwave.connect.trust.razorpay.key-secret=local-key-secret",
        "exiwave.connect.trust.razorpay.webhook-secret=local-webhook-secret", "exiwave.connect.trust.report-threshold=2",
        // Background workers off: other test contexts (gate OFF) share this database; this one must not answer their chats.
        "exiwave.connect.engine.enabled=false"})
class BusinessTrustIT extends AbstractIT {
    static HttpServer razorpay;
    static final AtomicInteger orders = new AtomicInteger();
    static final AtomicReference<String> lastAuth = new AtomicReference<>();
    static final AtomicReference<String> lastBody = new AtomicReference<>();

    @DynamicPropertySource
    static void razorpayStub(DynamicPropertyRegistry r) throws Exception {
        razorpay = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        razorpay.createContext("/v1/orders", ex -> {
            lastAuth.set(ex.getRequestHeaders().getFirst("Authorization"));
            String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            lastBody.set(body);
            long amount = Long.parseLong(body.replaceAll("(?s).*\"amount\"\\s*:\\s*(\\d+).*", "$1"));
            byte[] out = ("{\"id\":\"order_" + orders.incrementAndGet() + UUID.randomUUID().toString().substring(0, 8) + "\",\"amount\":" + amount + ",\"currency\":\"INR\",\"status\":\"created\"}").getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        razorpay.start();
        r.add("exiwave.connect.trust.razorpay.base-url", () -> "http://127.0.0.1:" + razorpay.getAddress().getPort());
    }

    @AfterAll
    static void stop() { if (razorpay != null) razorpay.stop(0); }

    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired ConnectRepositories.BusinessAccounts accounts;
    @Autowired BusinessChatRuntime runtime;
    @Autowired BusinessVerificationService verification;
    @Autowired PlanService plans;
    @Autowired EmailSender mail;
    @Autowired JdbcTemplate jdbc;

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    String fail(org.springframework.test.web.servlet.ResultActions r, int status) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(status);
        return res.getResponse().getContentAsString();
    }

    String lastCode() {
        Matcher m = Pattern.compile("\\b(\\d{6})\\b").matcher(((EmailConfig.MemoryEmailSender) mail).last().body());
        assertThat(m.find()).isTrue();
        return m.group(1);
    }

    static Map<String, Object> node(String id, String type, Map<String, Object> cfg) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id); n.put("type", type); n.put("label", id); n.put("position", Map.of("x", 0, "y", 0)); n.put("config", cfg);
        return n;
    }
    static Map<String, Object> edge(String from, String to, String port) { return Map.of("id", from + "-" + to, "source", from, "target", to, "sourceHandle", port); }
    static Map<String, Object> welcome(String biz, String text) {
        return Map.of("nodes", List.of(node("greet", "TRIGGER_GREETING", Map.of("businessAccountId", biz, "entry", true)), node("hello", "SEND_TEXT", Map.of("text", text))),
                "edges", List.of(edge("greet", "hello", "out")));
    }

    void upload(String o, String requestId, Session as, String name, byte[] data) throws Exception {
        ok(mvc.perform(auth(put(o + "/business-verification/requests/" + requestId + "/evidence"), as).param("fileName", name).param("type", "application/pdf")
                .contentType(MediaType.APPLICATION_OCTET_STREAM).content(data)));
    }

    /** A valid GSTIN no other test run used (registration numbers are fraud-checked across businesses). */
    static String freshGstin() {
        String chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        Random r = new Random();
        StringBuilder g = new StringBuilder("27");
        for (int i = 0; i < 5; i++) g.append((char) ('A' + r.nextInt(26)));
        for (int i = 0; i < 4; i++) g.append(r.nextInt(10));
        g.append((char) ('A' + r.nextInt(26))).append('1').append('Z');
        int sum = 0;
        for (int i = 0; i < 14; i++) { int v = chars.indexOf(g.charAt(i)) * (i % 2 == 0 ? 1 : 2); sum += v / 36 + v % 36; }
        return g.append(chars.charAt((36 - sum % 36) % 36)).toString();
    }

    static byte[] pdf(String marker) { return ("%PDF-1.4\n% " + marker + "\n%%EOF").getBytes(StandardCharsets.US_ASCII); }

    @Test
    void verifyThenPayThenPublish_fraudChecks_payments_reportsAndExpiry() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session reviewer = signUp();
        platformAdmins.save(new PlatformAdmin(reviewer.userId(), PlatformRole.PLATFORM_ADMIN, null, Instant.now()));
        Session owner = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Fashion Hub " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", owner.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", owner)).get(0).get("id").asText() + "/accept", owner));
        String o = "/api/v1/connect/orgs/" + orgId;
        String handle = "fh" + UUID.randomUUID().toString().substring(0, 6);
        JsonNode bizView = ok(postJson(o + "/business-accounts", owner, Map.of("handle", handle, "displayName", "Fashion Hub", "category", "RETAIL")));
        String biz = bizView.get("id").asText();
        UUID bizUser = UUID.fromString(bizView.get("userId").asText());
        String b = o + "/business-accounts/" + biz;
        assertThat(bizView.get("category").asText()).isEqualTo("RETAIL");
        assertThat(bizView.get("tickStatus").asText()).isEqualTo("UNVERIFIED");

        // ---- 1. Nothing can be published before verification + plan; the reasons are spelled out.
        String wf = ok(postJson(o + "/workflows", owner, Map.of("name", "Welcome", "definition", welcome(biz, "Welcome to Fashion Hub!")))).get("workflow").get("id").asText();
        JsonNode detail = ok(getAs(o + "/workflows/" + wf, owner));
        assertThat(detail.get("publishBlockers").toString()).contains("verified").contains("plan");
        assertThat(fail(postJson(o + "/workflows/" + wf + "/publish", owner, Map.of()), 422)).contains("Get @" + handle + " verified").contains("₹399/month");
        // … and a platform admin can't hand out a tick without the review either.
        assertThat(fail(postJson("/api/v1/admin/business-accounts/" + biz + "/verify", platform, Map.of("verified", true)), 409)).contains("verification request");
        // … and no plan can be bought before the tick.
        assertThat(fail(postJson(b + "/plan/orders", owner, Map.of("interval", "MONTHLY")), 409)).contains("verified");

        // ---- 2. Work email: personal mailboxes refused, code proves the official one.
        assertThat(fail(postJson(b + "/verification/email", owner, Map.of("email", "owner@gmail.com", "category", "RETAIL")), 400)).contains("official work email");
        ok(postJson(b + "/verification/email", owner, Map.of("email", "Owner@FashionHub.co.in", "category", "RETAIL")));
        ok(postJson(b + "/verification/email/confirm", owner, Map.of("code", lastCode())));

        // ---- 3. Request: invalid GSTIN refused up front; unproven contact email / missing documents block submission.
        Map<String, Object> req = new LinkedHashMap<>(Map.of("category", "RETAIL", "legalName", "Fashion Hub Retail Pvt Ltd", "registrationType", "GSTIN",
                "registrationNumber", "27AAPFU0939F1ZX", "contactEmail", "other@fashionhub.co.in", "website", "https://fashionhub.co.in", "declaration", true));
        assertThat(fail(postJson(b + "/verification/requests", owner, req), 400)).contains("GSTIN");
        req.put("registrationNumber", freshGstin());
        String r1 = ok(postJson(b + "/verification/requests", owner, req)).get("id").asText();
        String blocked = fail(postJson(o + "/business-verification/requests/" + r1 + "/submit", owner), 400);
        assertThat(blocked).contains("Verify your official work email").contains("Attach at least 1 document");
        ok(postJson(o + "/business-verification/requests/" + r1 + "/withdraw", owner));

        req.put("contactEmail", "owner@fashionhub.co.in");
        String r2 = ok(postJson(b + "/verification/requests", owner, req)).get("id").asText();
        upload(o, r2, owner, "gst-certificate", pdf("gst-" + UUID.randomUUID()));
        JsonNode submitted = ok(postJson(o + "/business-verification/requests/" + r2 + "/submit", owner));
        assertThat(submitted.get("status").asText()).isEqualTo("PENDING");
        assertThat(submitted.toString()).doesNotContain("riskScore");          // owners don't see the fraud scoring
        assertThat(ok(getAs(b + "/trust", owner)).get("tick").get("status").asText()).isEqualTo("PENDING");

        // ---- 4. Review: owners can't review; a reviewer sees the findings and approves → tick.
        fail(postJson("/api/v1/admin/business-verification/requests/" + r2 + "/approve", owner, Map.of("reason", "ok")), 403);
        JsonNode queue = ok(getAs("/api/v1/admin/business-verification/requests", reviewer));
        assertThat(queue.get("items").toString()).contains(r2);
        JsonNode rd = ok(getAs("/api/v1/admin/business-verification/requests/" + r2, reviewer));
        assertThat(rd.get("contactEmailProven").asBoolean()).isTrue();
        assertThat(rd.get("findings").toString()).contains("NEW_ORGANIZATION").doesNotContain("IMPERSONATION");
        ok(postJson("/api/v1/admin/business-verification/requests/" + r2 + "/approve", reviewer, Map.of("reason", "GST certificate matches the legal name")));
        JsonNode trust = ok(getAs(b + "/trust", owner));
        assertThat(trust.get("tick").get("active").asBoolean()).isTrue();
        assertThat(trust.get("tick").get("categoryLabel").asText()).isEqualTo("Retail & shopping");
        assertThat(trust.get("canPublish").asBoolean()).isFalse();
        assertThat(trust.get("publishBlockers").toString()).contains("plan");
        // Customers now find it — with its category
        Session customer = signUp();
        JsonNode entry = ok(getAs("/api/v1/businesses/" + handle, customer));
        assertThat(entry.get("verified").asBoolean()).isTrue();
        assertThat(entry.get("category").asText()).isEqualTo("RETAIL");
        assertThat(entry.get("categoryLabel").asText()).isEqualTo("Retail & shopping");

        // ---- 5. Pay: the amount comes from the server; a forged signature is refused; the right one activates the plan.
        JsonNode order = ok(postJson(b + "/plan/orders", owner, Map.of("interval", "MONTHLY", "amountPaise", 100)));
        assertThat(order.get("amountPaise").asLong()).isEqualTo(39900);
        assertThat(order.get("keyId").asText()).isEqualTo("rzp_test_local");
        assertThat(lastBody.get()).contains("\"amount\":39900").contains("INR");
        assertThat(new String(Base64.getDecoder().decode(lastAuth.get().substring(6)), StandardCharsets.UTF_8)).isEqualTo("rzp_test_local:local-key-secret");
        String orderId = order.get("orderId").asText();
        String payId1 = "pay_" + UUID.randomUUID().toString().substring(0, 12), payId2 = "pay_" + UUID.randomUUID().toString().substring(0, 12);
        fail(postJson(b + "/plan/confirm", owner, Map.of("orderId", orderId, "paymentId", payId1, "signature", "deadbeef")), 400);
        assertThat(ok(getAs(b + "/trust", owner)).get("plan").get("active").asBoolean()).isFalse();
        String sig = Hashing.hmacSha256Hex("local-key-secret", orderId + "|" + payId1);
        JsonNode paid = ok(postJson(b + "/plan/confirm", owner, Map.of("orderId", orderId, "paymentId", payId1, "signature", sig)));
        assertThat(paid.get("plan").get("active").asBoolean()).isTrue();
        assertThat(paid.get("canPublish").asBoolean()).isTrue();
        Instant firstEnd = Instant.parse(paid.get("plan").get("expiresAt").asText());
        // the webhook for the same payment arrives later: no second extension
        String hook = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"" + payId1 + "\",\"order_id\":\"" + orderId + "\",\"amount\":39900,\"currency\":\"INR\"}}}}";
        fail(mvc.perform(post("/api/v1/public/billing/razorpay/webhook").contentType(MediaType.APPLICATION_JSON).header("X-Razorpay-Signature", "bad").content(hook)), 401);
        JsonNode w = ok(mvc.perform(post("/api/v1/public/billing/razorpay/webhook").contentType(MediaType.APPLICATION_JSON)
                .header("X-Razorpay-Signature", Hashing.hmacSha256Hex("local-webhook-secret", hook)).content(hook)));
        assertThat(w.asText()).isEqualTo("duplicate");
        assertThat(Instant.parse(ok(getAs(b + "/trust", owner)).get("plan").get("expiresAt").asText()).truncatedTo(java.time.temporal.ChronoUnit.MILLIS))
                .isEqualTo(firstEnd.truncatedTo(java.time.temporal.ChronoUnit.MILLIS));

        // a yearly renewal paid only through the webhook (browser closed) extends from the current end; tampered amounts are ignored
        String order2 = ok(postJson(b + "/plan/orders", owner, Map.of("interval", "YEARLY"))).get("orderId").asText();
        String tampered = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"" + payId2 + "\",\"order_id\":\"" + order2 + "\",\"amount\":100,\"currency\":\"INR\"}}}}";
        assertThat(ok(mvc.perform(post("/api/v1/public/billing/razorpay/webhook").contentType(MediaType.APPLICATION_JSON)
                .header("X-Razorpay-Signature", Hashing.hmacSha256Hex("local-webhook-secret", tampered)).content(tampered))).asText()).isEqualTo("mismatch");
        String good = tampered.replace("\"amount\":100", "\"amount\":399000");
        assertThat(ok(mvc.perform(post("/api/v1/public/billing/razorpay/webhook").contentType(MediaType.APPLICATION_JSON)
                .header("X-Razorpay-Signature", Hashing.hmacSha256Hex("local-webhook-secret", good)).content(good))).asText()).isEqualTo("paid");
        JsonNode afterYear = ok(getAs(b + "/trust", owner));
        assertThat(Instant.parse(afterYear.get("plan").get("expiresAt").asText())).isAfter(firstEnd.plusSeconds(364L * 86400));
        assertThat(afterYear.get("payments")).hasSize(2);

        // ---- 6. Publish works now, and the business answers "Hi".
        ok(postJson(o + "/workflows/" + wf + "/publish", owner, Map.of("notes", "v1")));
        Customer c = new Customer(customer);
        c.say(bizUser, "Hi");
        List<JsonNode> replies = c.await(UUID.fromString(biz), bizUser, 2);
        assertThat(replies.toString()).contains("Welcome to Fashion Hub!");

        // ---- 7. Plan lapses → automated answers pause (and new publishes stop); renewal brings them back.
        jdbc.update("update business_account set plan_expires_at = now() - interval '1 minute' where id = ?::uuid", biz);
        c.say(bizUser, "Hi");
        List<JsonNode> paused = c.await(UUID.fromString(biz), bizUser, 1);
        assertThat(paused.toString()).contains("isn't available right now").doesNotContain("Welcome to Fashion Hub!");
        assertThat(fail(postJson(o + "/workflows/" + wf + "/publish", owner, Map.of()), 422)).contains("plan has ended");
        jdbc.update("update business_account set plan_expires_at = now() + interval '10 days' where id = ?::uuid", biz);

        // ---- 8. Customer reports: threshold (2 in this test) suspends the tick automatically → hidden + silent until reviewed.
        fail(postJson("/api/v1/businesses/by-user/" + bizUser + "/report", owner, Map.of("reason", "SCAM")), 400);     // not your own business
        ok(postJson("/api/v1/businesses/by-user/" + bizUser + "/report", customer, Map.of("reason", "SCAM", "note", "Asked me to pay outside the app")));
        fail(postJson("/api/v1/businesses/by-user/" + bizUser + "/report", customer, Map.of("reason", "SPAM")), 409);
        assertThat(ok(getAs(b + "/trust", owner)).get("tick").get("status").asText()).isEqualTo("VERIFIED");
        ok(postJson("/api/v1/businesses/by-user/" + bizUser + "/report", signUp(), Map.of("reason", "IMPERSONATION")));
        assertThat(ok(getAs(b + "/trust", owner)).get("tick").get("status").asText()).isEqualTo("SUSPENDED");
        fail(getAs("/api/v1/businesses/" + handle, customer), 404);
        assertThat(fail(postJson(b + "/verification/requests", owner, req), 400)).contains("on hold");
        // only a verification admin / super admin reinstates
        fail(postJson("/api/v1/admin/business-accounts/" + biz + "/tick/reinstate", reviewer, Map.of("reason", "checked")), 403);
        assertThat(ok(postJson("/api/v1/admin/business-accounts/" + biz + "/tick/reinstate", platform, Map.of("reason", "Reports were a competitor's"))).get("active").asBoolean()).isTrue();
        assertThat(ok(getAs("/api/v1/admin/business-accounts/" + biz + "/tick/history", reviewer)).toString()).contains("AUTO_SUSPENDED").contains("REINSTATE").contains("APPROVED");

        // ---- 9. Renaming removes the tick (it vouched for the old name); expiry job ends old ticks.
        ok(patchJson(b, owner, Map.of("displayName", "Fashion Hub Outlet")));
        assertThat(ok(getAs(b + "/trust", owner)).get("tick").get("status").asText()).isEqualTo("UNVERIFIED");
        jdbc.update("update business_account set tick_status = 'VERIFIED', verified = true, tick_expires_at = now() - interval '1 hour' where id = ?::uuid", biz);
        assertThat(verification.sweepExpiry(50)).isGreaterThanOrEqualTo(1);
        assertThat(ok(getAs(b + "/trust", owner)).get("tick").get("status").asText()).isEqualTo("EXPIRED");
    }

    @Test
    void fraudChecksFlagCopiedDocumentsAndImpersonation_andHighRiskNeedsAcknowledgement() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session reviewer = signUp();
        platformAdmins.save(new PlatformAdmin(reviewer.userId(), PlatformRole.PLATFORM_ADMIN, null, Instant.now()));
        byte[] shared = pdf("shared-" + UUID.randomUUID());
        String number = freshGstin();
        String[] reqIds = new String[2];
        for (int i = 0; i < 2; i++) {
            Session owner = signUp();
            String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Org " + i + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", owner.phone()))).get("id").asText();
            ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", owner)).get(0).get("id").asText() + "/accept", owner));
            String o = "/api/v1/connect/orgs/" + orgId;
            String name = i == 0 ? "Bright Bank Loans" : "HDFC Bank Customer Care";
            String biz = ok(postJson(o + "/business-accounts", owner, Map.of("handle", "b" + i + UUID.randomUUID().toString().substring(0, 6), "displayName", name, "category", "RETAIL"))).get("id").asText();
            String b = o + "/business-accounts/" + biz;
            String domain = i == 0 ? "brightloans.in" : "hdfc-care.in";
            ok(postJson(b + "/verification/email", owner, Map.of("email", "kyc@" + domain, "category", "RETAIL")));
            ok(postJson(b + "/verification/email/confirm", owner, Map.of("code", lastCode())));
            String r = ok(postJson(b + "/verification/requests", owner, Map.of("category", "RETAIL", "legalName", "Bright Retail LLP", "registrationType", "GSTIN",
                    "registrationNumber", number, "contactEmail", "kyc@" + domain, "website", "https://example.org", "declaration", true))).get("id").asText();
            upload(o, r, owner, "certificate", shared);
            ok(postJson(o + "/business-verification/requests/" + r + "/submit", owner));
            reqIds[i] = r;
        }
        JsonNode second = ok(getAs("/api/v1/admin/business-verification/requests/" + reqIds[1], reviewer));
        String findings = second.get("findings").toString();
        assertThat(findings).contains("DOCUMENT_REUSED").contains("REGISTRATION_REUSED").contains("IMPERSONATION").contains("LURE_WORDS").contains("WEBSITE_MISMATCH");
        assertThat(second.get("riskScore").asInt()).isGreaterThanOrEqualTo(80);
        // the queue puts the riskiest first
        JsonNode items = ok(getAs("/api/v1/admin/business-verification/requests", reviewer)).get("items");
        assertThat(items.get(0).get("riskScore").asInt()).isGreaterThanOrEqualTo(items.get(items.size() - 1).get("riskScore").asInt());
        // high-risk findings must be acknowledged explicitly
        assertThat(fail(postJson("/api/v1/admin/business-verification/requests/" + reqIds[1] + "/approve", reviewer, Map.of("reason", "looks fine")), 400)).contains("high-risk");
        ok(postJson("/api/v1/admin/business-verification/requests/" + reqIds[1] + "/reject", reviewer, Map.of("reason", "Impersonates a bank; documents copied from another business")));
        assertThat(ok(getAs("/api/v1/admin/business-verification/requests?status=REJECTED", reviewer)).get("items").toString()).contains(reqIds[1]);
    }

    @Test
    void shopWithoutADomainEmail_verifiesWithGstinAndTwoDocuments_reviewerMustAcknowledge() throws Exception {
        Session platform = signUp(), owner = signUp(), reviewer = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        platformAdmins.save(new PlatformAdmin(reviewer.userId(), PlatformRole.PLATFORM_ADMIN, null, Instant.now()));
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Saree shop " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", owner.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", owner)).get(0).get("id").asText() + "/accept", owner));
        String o = "/api/v1/connect/orgs/" + orgId;
        String biz = ok(postJson(o + "/business-accounts", owner, Map.of("handle", "sr" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Silk Sarees House", "category", "RETAIL"))).get("id").asText();
        String b = o + "/business-accounts/" + biz;

        // Gmail + a shop licence: still blocked, and the message explains the GSTIN route
        String r1 = ok(postJson(b + "/verification/requests", owner, Map.of("category", "RETAIL", "legalName", "Silk Sarees House", "registrationType", "SHOP",
                "registrationNumber", "SHOP-123456", "contactEmail", "silksarees.house@gmail.com", "declaration", true))).get("id").asText();
        upload(o, r1, owner, "licence", pdf("lic-" + UUID.randomUUID()));
        assertThat(fail(postJson(o + "/business-verification/requests/" + r1 + "/submit", owner), 400)).contains("Gmail").contains("Choose GSTIN");
        ok(postJson(o + "/business-verification/requests/" + r1 + "/withdraw", owner));

        // Gmail + valid GSTIN: two documents needed, then it goes to review with a HIGH finding
        String r2 = ok(postJson(b + "/verification/requests", owner, Map.of("category", "RETAIL", "legalName", "Silk Sarees House", "registrationType", "GSTIN",
                "registrationNumber", freshGstin(), "contactEmail", "silksarees.house@gmail.com", "declaration", true))).get("id").asText();
        assertThat(ok(getAs(b + "/trust", owner)).toString()).contains("\"documentsNeeded\":2");
        upload(o, r2, owner, "gst-certificate", pdf("gst-" + UUID.randomUUID()));
        assertThat(fail(postJson(o + "/business-verification/requests/" + r2 + "/submit", owner), 400)).contains("at least 2 documents");
        upload(o, r2, owner, "shop-photo-and-licence", pdf("shop-" + UUID.randomUUID()));
        ok(postJson(o + "/business-verification/requests/" + r2 + "/submit", owner));
        JsonNode review = ok(getAs("/api/v1/admin/business-verification/requests/" + r2, reviewer));
        assertThat(review.get("findings").toString()).contains("NO_WORK_EMAIL").contains("GST portal");
        assertThat(fail(postJson("/api/v1/admin/business-verification/requests/" + r2 + "/approve", reviewer, Map.of("reason", "ok")), 400)).contains("high-risk");
        ok(postJson("/api/v1/admin/business-verification/requests/" + r2 + "/approve", reviewer,
                Map.of("reason", "GSTIN active on the GST portal; phoned the shop", "risksAcknowledged", true)));
        assertThat(accounts.findById(UUID.fromString(biz)).orElseThrow().getTickStatus()).isEqualTo("VERIFIED");

        // regulated categories never get this route
        String bank = ok(postJson(o + "/business-accounts", owner, Map.of("handle", "bk" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Silk Finance", "category", "BANKING"))).get("id").asText();
        String r3 = ok(postJson(o + "/business-accounts/" + bank + "/verification/requests", owner, Map.of("category", "BANKING", "legalName", "Silk Finance", "registrationType", "GSTIN",
                "registrationNumber", freshGstin(), "contactEmail", "silkfinance@gmail.com", "declaration", true))).get("id").asText();
        upload(o, r3, owner, "a", pdf("a-" + UUID.randomUUID())); upload(o, r3, owner, "b", pdf("b-" + UUID.randomUUID()));
        assertThat(fail(postJson(o + "/business-verification/requests/" + r3 + "/submit", owner), 400)).contains("Gmail").doesNotContain("Choose GSTIN");
    }

    @Test
    void chatWorkflowLinksMustStayOnTheOrganizationsDomains() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session owner = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Links " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", owner.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", owner)).get(0).get("id").asText() + "/accept", owner));
        String o = "/api/v1/connect/orgs/" + orgId;
        ok(patchJson(o, owner, Map.of("profile", Map.of("allowedLinkDomains", List.of("myshop.in")))));
        String biz = ok(postJson(o + "/business-accounts", owner, Map.of("handle", "ln" + UUID.randomUUID().toString().substring(0, 6), "displayName", "My Shop"))).get("id").asText();
        JsonNode bad = ok(postJson(o + "/workflows", owner, Map.of("name", "W", "definition", welcome(biz, "Pay here: https://bit.ly/abc or http://myshop.in/pay or https://evil.example/x"))));
        String issues = bad.get("validation").toString();
        assertThat(issues).contains("Link shorteners").contains("Use https").contains("isn't on your organization's allowed domains");
        assertThat(bad.get("validation").get("valid").asBoolean()).isFalse();
        JsonNode good = ok(postJson(o + "/workflows", owner, Map.of("name", "W2", "definition", welcome(biz, "Shop at https://www.myshop.in/new?ref={{customer.name}} today"))));
        assertThat(good.get("validation").get("valid").asBoolean()).isTrue();
    }

    /** A customer app: one device with real X3DH keys (same as BusinessChatIT). */
    final class Customer {
        final Session s;
        final AgentKeyMaterial keys = AgentKeyMaterial.generate();
        Customer(Session s) throws Exception {
            this.s = s;
            ok(putJson("/api/v1/devices/me/keys", s, Map.of("identityKey", keys.identityKey(), "signedPrekey", keys.signedPrekey(), "oneTimePrekeys", List.of())));
        }
        void say(UUID bizUserId, String text) throws Exception {
            JsonNode bundles = ok(getAs("/api/v1/messages/keys/" + bizUserId, s)).get("devices");
            Map<String, String> per = new LinkedHashMap<>();
            String body = json.writeValueAsString(Map.of("text", text, "sentAt", Instant.now().toString()));
            for (JsonNode d : bundles) {
                X3dh.Bundle bundle = X3dh.Bundle.parse(d.get("deviceId").asText(), d.get("identityKey").asText(), d.get("signedPrekey").asText(),
                        d.path("oneTimePrekey").isTextual() ? d.get("oneTimePrekey").asText() : null, d.get("keyVersion").asInt());
                per.put(d.get("deviceId").asText(), X3dh.seal(keys.sender(), bundle, body));
            }
            ok(postJson("/api/v1/messages/direct", s, Map.of("recipientUserId", bizUserId, "clientMessageId", "c-" + UUID.randomUUID(), "contentType", "text",
                    "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)));
        }
        List<JsonNode> await(UUID bizAccountId, UUID bizUserId, int n) throws Exception {
            List<JsonNode> got = new ArrayList<>();
            long until = System.currentTimeMillis() + 15_000;
            while (System.currentTimeMillis() < until) {
                runtime.drain(bizAccountId);
                JsonNode envs = ok(getAs("/api/v1/messages/sync?limit=50", s)).get("envelopes");
                List<Map<String, Object>> acks = new ArrayList<>();
                for (JsonNode e : envs) {
                    acks.add(Map.of("envelopeId", e.get("envelopeId").asText(), "state", "READ"));
                    if (!"text".equals(e.get("contentType").asText()) || !bizUserId.toString().equals(e.get("senderId").asText())) continue;
                    String plain = X3dh.open(new X3dh.ReceiverKeys(keys.ikBoxSecret(), kv -> keys.spkSecret()), e.get("ciphertext").asText());
                    got.add(json.readTree(plain));
                }
                if (!acks.isEmpty()) ok(postJson("/api/v1/messages/ack", s, Map.of("acks", acks)));
                if (got.size() >= n) break;
                Thread.sleep(150);
            }
            return got;
        }
    }
}
