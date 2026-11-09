package com.exiwave.it;

import com.exiwave.connect.business.AgentKeyMaterial;
import com.exiwave.connect.business.Nacl;
import com.exiwave.connect.business.X3dh;
import com.exiwave.connect.conversation.BusinessChatRuntime;
import com.exiwave.common.crypto.Hashing;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * Business Messaging API end to end: a business's software messages opted-in customers (end-to-end encrypted), never
 * anyone else; replies, button taps and opt-in changes reach its signed webhook.
 */
class BusinessMessagingIT extends AbstractIT {
    @Autowired BusinessChatRuntime runtime;

    final class Customer {
        final Session s;
        final AgentKeyMaterial keys = AgentKeyMaterial.generate();
        Customer(Session s) throws Exception {
            this.s = s;
            ok(putJson("/api/v1/devices/me/keys", s, Map.of("identityKey", keys.identityKey(), "signedPrekey", keys.signedPrekey(), "oneTimePrekeys", List.of())));
        }

        void send(UUID bizUserId, String contentType, Map<String, Object> body) throws Exception {
            JsonNode bundles = ok(getAs("/api/v1/messages/keys/" + bizUserId, s)).get("devices");
            Map<String, String> per = new LinkedHashMap<>();
            Map<String, Object> b = new LinkedHashMap<>(body);
            b.put("sentAt", Instant.now().toString());
            for (JsonNode d : bundles) {
                X3dh.Bundle bundle = X3dh.Bundle.parse(d.get("deviceId").asText(), d.get("identityKey").asText(), d.get("signedPrekey").asText(),
                        d.path("oneTimePrekey").isTextual() ? d.get("oneTimePrekey").asText() : null, d.get("keyVersion").asInt());
                per.put(d.get("deviceId").asText(), X3dh.seal(keys.sender(), bundle, json.writeValueAsString(b)));
            }
            ok(postJson("/api/v1/messages/direct", s, Map.of("recipientUserId", bizUserId, "clientMessageId", "c-" + UUID.randomUUID(), "contentType", contentType,
                    "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)));
        }

        /** A photo the way the app sends it: encrypted with a fresh key, uploaded, then announced in an encrypted message. */
        void sendPhoto(UUID bizUserId, byte[] photo, String caption) throws Exception {
            byte[] key = Nacl.random(Nacl.KEY), nonce = Nacl.random(Nacl.NONCE);
            byte[] box = Nacl.secretbox(photo, nonce, key);
            JsonNode t = ok(postJson("/api/v1/transfers", s, Map.of("recipientUserId", bizUserId, "fileName", "photo.png", "contentType", "application/octet-stream", "size", box.length)));
            String id = t.get("id").asText();
            mvc.perform(auth(put("/api/v1/transfers/" + id + "/content").contentType(MediaType.APPLICATION_OCTET_STREAM).content(box), s)).andReturn();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("transferId", id); body.put("fileName", "photo.png"); body.put("mimeType", "image/png"); body.put("size", box.length);
            body.put("mediaKey", Base64.getEncoder().encodeToString(key)); body.put("mediaNonce", Base64.getEncoder().encodeToString(nonce));
            if (caption != null) body.put("text", caption);
            send(bizUserId, "media", body);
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
                    got.add(json.readTree(X3dh.open(new X3dh.ReceiverKeys(keys.ikBoxSecret(), kv -> keys.spkSecret()), e.get("ciphertext").asText())));
                }
                if (!acks.isEmpty()) ok(postJson("/api/v1/messages/ack", s, Map.of("acks", acks)));
                if (got.size() >= n) break;
                Thread.sleep(150);
            }
            got.sort(Comparator.comparing(j -> j.get("sentAt").asText()));
            return got;
        }

        List<JsonNode> quiet(UUID bizAccountId, UUID bizUserId) throws Exception {
            runtime.drain(bizAccountId);
            Thread.sleep(600);
            return await(bizAccountId, bizUserId, 0);
        }
    }

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    int status(org.springframework.test.web.servlet.ResultActions r) throws Exception { return r.andReturn().getResponse().getStatus(); }

    record Hit(String sig, String ts, String body) {}

    JsonNode apiSend(String key, String idem, Map<String, Object> body, int expect) throws Exception {
        var b = post("/api/v1/public/connect/messages").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)).header("X-ExiWave-Key", key);
        if (idem != null) b.header("Idempotency-Key", idem);
        var res = mvc.perform(b).andReturn().getResponse();
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(expect);
        return json.readTree(res.getContentAsString()).path("data");
    }

    @Test
    void businessSoftware_messagesOnlyOptedInCustomers_andGetsRepliesOnItsWebhook() throws Exception {
        List<Hit> hits = new CopyOnWriteArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/hook", ex -> {
            hits.add(new Hit(ex.getRequestHeaders().getFirst("X-ExiWave-Signature"), ex.getRequestHeaders().getFirst("X-ExiWave-Timestamp"),
                    new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
            ex.sendResponseHeaders(200, -1); ex.close();
        });
        server.start();
        try {
            Session owner = signUp();
            String sfx = UUID.randomUUID().toString().substring(0, 5);
            String orgId = ok(postJson("/api/v1/connect/register", owner, Map.of("name", "City Bank " + sfx, "industryCode", "RETAIL", "acceptTerms", true))).get("id").asText();
            String o = "/api/v1/connect/orgs/" + orgId;
            String handle = "citybank" + sfx;
            JsonNode biz = ok(postJson(o + "/business-accounts", owner, Map.of("handle", handle, "displayName", "City Bank " + sfx)));
            UUID bizId = UUID.fromString(biz.get("id").asText()), bizUser = UUID.fromString(biz.get("userId").asText());
            String key = ok(postJson(o + "/api-keys", owner, Map.of("name", "Core banking"))).get("apiKey").asText();
            String product = ok(postJson(o + "/catalog/items", owner, Map.of("type", "SERVICE", "name", "Fixed deposit", "priceMinor", 1000000, "currency", "INR", "status", "PUBLISHED"))).get("id").asText();

            // ---- webhook: owner-only, signing secret shown once, test ping is signed
            Session stranger = signUp();
            String hook = "http://127.0.0.1:" + server.getAddress().getPort() + "/hook";
            assertThat(status(putJson(o + "/message-webhook", stranger, Map.of("url", hook)))).isIn(403, 404);
            String secret = ok(putJson(o + "/message-webhook", owner, Map.of("url", hook))).get("secret").asText();
            assertThat(secret).startsWith("whsec_");
            assertThat(ok(getAs(o + "/message-webhook", owner)).has("secret")).as("secret never shown again").isFalse();
            assertThat(ok(postJson(o + "/message-webhook/test", owner, Map.of())).get("lastStatus").asText()).isEqualTo("200");
            Hit ping = hits.get(0);
            assertThat(ping.sig()).isEqualTo("sha256=" + Hashing.hmacSha256Hex(secret, ping.ts() + "." + ping.body()));
            assertThat(ping.body()).contains("\"type\":\"ping\"");

            Customer c = new Customer(signUp());
            Customer other = new Customer(signUp());

            // ---- nobody opted in yet: refused, and an unknown number looks exactly the same
            JsonNode refused = apiSend(key, null, Map.of("from", "@" + handle, "to", c.s.phone(), "text", "Your statement is ready"), 200);
            assertThat(refused.get("status").asText()).isEqualTo("NOT_ALLOWED");
            assertThat(apiSend(key, null, Map.of("from", handle, "to", "+919999900000", "text", "hi"), 200).get("status").asText()).isEqualTo("NOT_ALLOWED");
            assertThat(c.quiet(bizId, bizUser)).isEmpty();
            // bad requests are explained
            apiSend("exw_live_wrong", null, Map.of("from", handle, "to", c.s.phone(), "text", "x"), 401);
            apiSend(key, null, Map.of("from", "@nosuchbusiness" + sfx, "to", c.s.phone(), "text", "x"), 404);
            apiSend(key, null, Map.of("from", handle, "to", "not a phone", "text", "x"), 400);
            apiSend(key, null, Map.of("from", handle, "to", c.s.phone()), 400);

            // ---- the customer opts in
            c.send(bizUser, "text", Map.of("text", "Allow updates"));
            assertThat(c.await(bizId, bizUser, 2).stream().map(m -> m.path("text").asText()).toList()).anySatisfy(t -> assertThat(t).contains("can now send you updates"));
            JsonNode sent = apiSend(key, "stmt-2026-11", Map.of("from", handle, "to", c.s.phone(), "text", "Your November statement is ready.",
                    "buttons", List.of(Map.of("id", "view", "label", "View"), Map.of("id", "later", "label", "Later"))), 200);
            assertThat(sent.get("status").asText()).isEqualTo("SENT");
            JsonNode msg = c.await(bizId, bizUser, 1).get(0);
            assertThat(msg.get("kind").asText()).isEqualTo("bbuttons");
            assertThat(msg.get("bbuttons").get("token").asText()).isEqualTo("api:" + sent.get("messageId").asText());
            // repeat-safe: same Idempotency-Key, same answer, no second message
            assertThat(apiSend(key, "stmt-2026-11", Map.of("from", handle, "to", c.s.phone(), "text", "Your November statement is ready."), 200).get("messageId").asText())
                    .isEqualTo(sent.get("messageId").asText());
            assertThat(c.quiet(bizId, bizUser)).isEmpty();
            // a product card
            assertThat(apiSend(key, null, Map.of("from", handle, "to", c.s.phone(), "productId", product, "text", "New rate: 7.5%"), 200).get("status").asText()).isEqualTo("SENT");
            assertThat(c.await(bizId, bizUser, 2).stream().map(m -> m.path("kind").asText()).toList()).contains("bcard");

            // ---- the customer taps a button and writes: both reach the webhook, signed
            hits.clear();
            c.send(bizUser, "text", Map.of("kind", "bselect", "text", "View", "bselect", Map.of("id", "view", "token", "api:" + sent.get("messageId").asText())));
            assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("got your answer");
            c.send(bizUser, "text", Map.of("text", "When is my EMI due?"));
            c.await(bizId, bizUser, 1);
            long until = System.currentTimeMillis() + 10_000;
            while (hits.size() < 2 && System.currentTimeMillis() < until) Thread.sleep(100);
            assertThat(hits).hasSizeGreaterThanOrEqualTo(2);
            String all = hits.toString();
            assertThat(all).contains("button.pressed").contains("\"button\":\"view\"").contains("message.received").contains("When is my EMI due?").contains(c.s.phone());
            for (Hit h : hits) assertThat(h.sig()).isEqualTo("sha256=" + Hashing.hmacSha256Hex(secret, h.ts() + "." + h.body()));

            // ---- STOP UPDATES wins, even though the customer just wrote
            c.send(bizUser, "text", Map.of("text", "STOP UPDATES"));
            assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("won't send you updates");
            assertThat(apiSend(key, null, Map.of("from", handle, "to", c.s.phone(), "text", "Offer!"), 200).get("status").asText()).isEqualTo("NOT_ALLOWED");

            // ---- another organization's key can't use this business
            Session owner2 = signUp();
            String o2 = "/api/v1/connect/orgs/" + ok(postJson("/api/v1/connect/register", owner2, Map.of("name", "Other Co " + sfx, "industryCode", "RETAIL", "acceptTerms", true))).get("id").asText();
            String key2 = ok(postJson(o2 + "/api-keys", owner2, Map.of("name", "k"))).get("apiKey").asText();
            apiSend(key2, null, Map.of("from", handle, "to", other.s.phone(), "text", "x"), 404);

            // ---- fair use: 20 messages a day per customer
            other.send(bizUser, "text", Map.of("text", "allow updates"));
            other.await(bizId, bizUser, 2);
            for (int i = 0; i < 20; i++) apiSend(key, null, Map.of("from", handle, "to", other.s.phone(), "text", "n" + i), 200);
            apiSend(key, null, Map.of("from", handle, "to", other.s.phone(), "text", "too many"), 429);
        } finally {
            server.stop(0);
        }
    }
}
