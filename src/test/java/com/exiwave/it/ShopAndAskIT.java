package com.exiwave.it;

import com.exiwave.connect.business.AgentKeyMaterial;
import com.exiwave.connect.business.Nacl;
import com.exiwave.connect.business.X3dh;
import com.exiwave.connect.conversation.BusinessChatRuntime;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * The Shop in the app and "Ask about this": a customer browses a business's products (photos, prices, categories,
 * search), asks the team about one, sends a photo — all end-to-end encrypted to the business — and the team sees the
 * product and the photo in Conversations, answers, and sends a product card back. No workflow is needed for any of it.
 */
class ShopAndAskIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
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

    static final byte[] PNG = new byte[2048];
    static { new Random(7).nextBytes(PNG); System.arraycopy(new byte[]{(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}, 0, PNG, 0, 8); }

    @Test
    void customerBrowsesTheShop_asksAboutAProduct_sendsAPhoto_teamAnswers() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String sfx = UUID.randomUUID().toString().substring(0, 5);
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Saree House " + sfx, "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        String handle = "saree" + sfx;
        JsonNode bizView = ok(postJson(o + "/business-accounts", admin, Map.of("handle", handle, "displayName", "Saree House " + sfx)));
        UUID bizId = UUID.fromString(bizView.get("id").asText()), bizUser = UUID.fromString(bizView.get("userId").asText());
        Customer early = new Customer(signUp());
        // only verified businesses have a Shop (same rule as being found in search)
        assertThat(status(getAs("/api/v1/businesses/" + handle + "/shop", early.s))).isEqualTo(404);
        ok(postJson("/api/v1/admin/business-accounts/" + bizId + "/verify", platform, Map.of("verified", true)));
        String silk = ok(postJson(o + "/catalog/items", admin, Map.of("type", "PRODUCT", "name", "Kanchi Silk Saree", "description", "Pure silk, gold zari border",
                "category", "Silk", "priceMinor", 249900, "currency", "INR", "status", "PUBLISHED", "externalId", "SKU-1"))).get("id").asText();
        ok(postJson(o + "/catalog/items", admin, Map.of("type", "PRODUCT", "name", "Cotton Saree", "category", "Cotton", "priceMinor", 89900, "currency", "INR", "status", "PUBLISHED")));
        ok(postJson(o + "/catalog/items", admin, Map.of("type", "PRODUCT", "name", "Secret new design", "category", "Silk", "status", "DRAFT")));
        ok(postJson(o + "/catalog/items", admin, Map.of("type", "INFO", "name", "Store timings", "description", "10 to 9", "status", "PUBLISHED")));

        // ---- 1. The Shop: published goods only, by category, searchable; nothing internal
        Customer c = new Customer(signUp());
        JsonNode shop = ok(getAs("/api/v1/businesses/" + handle + "/shop", c.s));
        assertThat(shop.get("business").get("handle").asText()).isEqualTo(handle);
        assertThat(shop.get("categories").toString()).contains("\"name\":\"Silk\",\"count\":1").contains("\"name\":\"Cotton\",\"count\":1");
        assertThat(shop.get("items").get("totalItems").asInt()).isEqualTo(2);
        assertThat(shop.toString()).doesNotContain("Secret new design").doesNotContain("Store timings").doesNotContain("SKU-1").doesNotContain("priceMinor");
        assertThat(ok(getAs("/api/v1/businesses/" + handle + "/shop?category=silk", c.s)).get("items").get("items").get(0).get("price").asText()).isEqualTo("2499.00");
        assertThat(ok(getAs("/api/v1/businesses/" + handle + "/shop?q=zari", c.s)).get("items").get("totalItems").asInt()).isEqualTo(1);
        assertThat(ok(getAs("/api/v1/businesses/" + handle + "/shop?q=100%25", c.s)).get("items").get("totalItems").asInt()).isZero();
        assertThat(status(getAs("/api/v1/businesses/nobody" + sfx + "/shop", c.s))).isEqualTo(404);

        // ---- 2. "Ask about this": product details at once, and the question goes to the team with the product
        c.send(bizUser, "text", Map.of("kind", "bask", "text", "Is this available in red?", "bask", Map.of("id", silk)));
        List<JsonNode> r1 = c.await(bizId, bizUser, 3);
        assertThat(r1).anySatisfy(m -> {
            assertThat(m.path("kind").asText()).isEqualTo("bcard");
            assertThat(m.get("bcard").get("name").asText()).isEqualTo("Kanchi Silk Saree");
            assertThat(m.get("bcard").get("price").asText()).isEqualTo("2499.00");
            assertThat(m.get("bcard").has("externalId")).isFalse();
        });
        assertThat(r1.get(r1.size() - 1).get("text").asText()).contains("with the Saree House " + sfx + " team");
        JsonNode conv = ok(getAs(o + "/conversations?status=HANDOFF", admin)).get("items").get(0);
        assertThat(conv.path("workflowId").isNull() || conv.path("workflowId").isMissingNode()).as("no workflow behind a Shop chat").isTrue();
        String convId = conv.get("id").asText();
        JsonNode detail = ok(getAs(o + "/conversations/" + convId, admin));
        assertThat(detail.get("canReply").asBoolean()).isTrue();
        JsonNode asked = detail.get("messages").get(0);
        assertThat(asked.get("text").asText()).isEqualTo("Is this available in red?");
        assertThat(asked.get("item").get("name").asText()).isEqualTo("Kanchi Silk Saree");
        assertThat(ok(getAs(o + "/tasks?status=OPEN", admin)).toString()).contains("Question about Kanchi Silk Saree");

        // asking again while the team has the chat: kept for the team, no automatic reply
        c.send(bizUser, "text", Map.of("kind", "bask", "text", "", "bask", Map.of("id", silk)));
        assertThat(c.quiet(bizId, bizUser)).isEmpty();

        // ---- 3. A photo: the team sees it in Conversations (decrypted from the end-to-end encrypted upload)
        c.sendPhoto(bizUser, PNG, "Like this one");
        assertThat(c.quiet(bizId, bizUser)).isEmpty();
        detail = ok(getAs(o + "/conversations/" + convId, admin));
        JsonNode photoMsg = detail.get("messages").get(2);
        assertThat(photoMsg.get("text").asText()).isEqualTo("Like this one");
        String photoId = photoMsg.get("photoId").asText();
        var res = mvc.perform(auth(get(o + "/conversations/" + convId + "/photos/" + photoId), admin)).andReturn().getResponse();
        assertThat(res.getStatus()).isEqualTo(200);
        assertThat(res.getContentType()).isEqualTo("image/png");
        assertThat(res.getContentAsByteArray()).isEqualTo(PNG);
        assertThat(res.getHeader("Cache-Control")).contains("no-store");
        // another organization can't see it
        Session stranger = signUp();
        assertThat(status(getAs(o + "/conversations/" + convId + "/photos/" + photoId, stranger))).isIn(403, 404);
        // something that isn't a photo is not stored
        byte[] notPhoto = "<svg onload=alert(1)>".getBytes();
        c.sendPhoto(bizUser, notPhoto, null);
        c.quiet(bizId, bizUser);
        assertThat(ok(getAs(o + "/conversations/" + convId, admin)).get("messages").get(3).get("text").asText()).contains("couldn't be opened");

        // ---- 4. The team answers and sends a product card
        ok(postJson(o + "/conversations/" + convId + "/reply", admin, Map.of("text", "Yes! Red is in stock.")));
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).isEqualTo("Yes! Red is in stock.");
        ok(postJson(o + "/conversations/" + convId + "/products", admin, Map.of("itemId", silk)));
        JsonNode card = c.await(bizId, bizUser, 1).get(0);
        assertThat(card.get("kind").asText()).isEqualTo("bcard");
        assertThat(ok(getAs(o + "/conversations/" + convId, admin)).get("messages").get(5).get("item").get("name").asText()).isEqualTo("Kanchi Silk Saree");
        assertThat(status(postJson(o + "/conversations/" + convId + "/products", admin, Map.of("itemId", UUID.randomUUID().toString())))).isEqualTo(400);

        // ---- 5. Closing ends it; an item that no longer exists is explained
        ok(postJson(o + "/conversations/" + convId + "/close", admin, Map.of()));
        c.send(bizUser, "text", Map.of("kind", "bask", "text", "?", "bask", Map.of("id", UUID.randomUUID().toString())));
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("isn't available any more");
    }

    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;

    void tap(Customer c, UUID bizUser, JsonNode buttons, String id) throws Exception {
        c.send(bizUser, "text", Map.of("kind", "bselect", "text", id, "bselect", Map.of("id", id, "token", buttons.get("bbuttons").get("token").asText())));
    }

    @Test
    void chatsEndPolitely_customerCanEnd_teamCanAsk_noAnswerClosesWithThanks() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String sfx = UUID.randomUUID().toString().substring(0, 5);
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Polite Shop " + sfx, "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        String shopName = "Polite Shop " + sfx;
        JsonNode bizView = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "polite" + sfx, "displayName", shopName)));
        UUID bizId = UUID.fromString(bizView.get("id").asText()), bizUser = UUID.fromString(bizView.get("userId").asText());
        String item = ok(postJson(o + "/catalog/items", admin, Map.of("type", "PRODUCT", "name", "Cotton Saree", "priceMinor", 89900, "currency", "INR", "status", "PUBLISHED"))).get("id").asText();
        Customer c = new Customer(signUp());
        java.util.function.Supplier<JsonNode> openChat = () -> { try { return ok(getAs(o + "/conversations?status=HANDOFF", admin)).get("items").get(0); } catch (Exception e) { throw new RuntimeException(e); } };

        // ---- 1. The team asks; "I still need help" keeps the chat with the team
        c.send(bizUser, "text", Map.of("kind", "bask", "text", "Price?", "bask", Map.of("id", item)));
        c.await(bizId, bizUser, 3);
        String conv = openChat.get().get("id").asText();
        JsonNode asked = ok(postJson(o + "/conversations/" + conv + "/ask-to-end", admin, Map.of()));
        assertThat(asked.get("conversation").get("endAskedAt").isTextual()).isTrue();
        JsonNode question = c.await(bizId, bizUser, 1).get(0);
        assertThat(question.get("kind").asText()).isEqualTo("bbuttons");
        assertThat(question.get("bbuttons").get("text").asText()).contains("anything else " + shopName);
        tap(c, bizUser, question, "__end_no");
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("will keep helping you");
        JsonNode still = ok(getAs(o + "/conversations/" + conv, admin));
        assertThat(still.get("conversation").get("status").asText()).isEqualTo("HANDOFF");
        assertThat(still.get("conversation").path("endAskedAt").isTextual()).isFalse();

        // ---- 2. Asked again; "All done" closes it with a thank-you and resolves the ticket
        ok(postJson(o + "/conversations/" + conv + "/ask-to-end", admin, Map.of()));
        tap(c, bizUser, c.await(bizId, bizUser, 1).get(0), "__end_yes");
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).isEqualTo("Thank you for chatting with " + shopName + "! 🙏 This chat is now closed. Send Hi any time you need us.");
        JsonNode closed = ok(getAs(o + "/conversations/" + conv, admin)).get("conversation");
        assertThat(closed.get("status").asText()).isEqualTo("CLOSED");
        assertThat(closed.get("endReason").asText()).isEqualTo("CUSTOMER_ENDED");
        assertThat(ok(getAs(o + "/tasks?status=OPEN", admin)).get("items").size()).isZero();

        // ---- 3. The customer can end any time ("End chat" from the app's menu, or typed)
        c.send(bizUser, "text", Map.of("kind", "bask", "text", "One more question", "bask", Map.of("id", item)));
        c.await(bizId, bizUser, 2);
        String conv2 = openChat.get().get("id").asText();
        c.send(bizUser, "text", Map.of("text", "End chat"));
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("This chat is now closed");
        assertThat(ok(getAs(o + "/conversations/" + conv2, admin)).get("conversation").get("status").asText()).isEqualTo("CLOSED");
        // nothing open: still a polite answer
        c.send(bizUser, "text", Map.of("text", "close chat!"));
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("Thank you for chatting with");

        // ---- 4. No answer for a day after the team asked: closed with a thank-you
        c.send(bizUser, "text", Map.of("kind", "bask", "text", "Delivery?", "bask", Map.of("id", item)));
        c.await(bizId, bizUser, 2);
        String conv3 = openChat.get().get("id").asText();
        ok(postJson(o + "/conversations/" + conv3 + "/ask-to-end", admin, Map.of()));
        c.await(bizId, bizUser, 1);
        jdbc.update("update connect_conversation set end_asked_at = now() - interval '25 hours' where id = ?::uuid", conv3);
        runtime.housekeeping();
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).startsWith("We haven't heard back, so we've closed this chat.");
        JsonNode auto = ok(getAs(o + "/conversations/" + conv3, admin)).get("conversation");
        assertThat(auto.get("status").asText()).isEqualTo("CLOSED");
        assertThat(auto.get("endReason").asText()).isEqualTo("NO_ANSWER_TO_END");
        // a closed chat can't be asked again
        assertThat(status(postJson(o + "/conversations/" + conv3 + "/ask-to-end", admin, Map.of()))).isIn(400, 409);
    }
}
