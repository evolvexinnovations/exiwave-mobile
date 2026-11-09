package com.exiwave.connect.conversation;

import com.exiwave.connect.business.BusinessMessenger;
import com.exiwave.connect.business.Nacl;
import com.exiwave.connect.catalog.CatalogImageService;
import com.exiwave.connect.catalog.CatalogService;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.integration.SecretCipher;
import com.exiwave.connect.support.Json;
import com.exiwave.identity.UserRepository;
import com.exiwave.transfer.TransferService;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * The customer talking to the business team directly, without any workflow: "Ask about this" on a product in the
 * Shop, and photos the customer sends ("do you have this in blue?"). The team sees the product card and the photos in
 * Conversations and answers from there. Runs inside {@link BusinessChatRuntime}'s per-business lock and transaction.
 *
 * <p>Such a chat is an ordinary conversation in HANDOFF with no workflow behind it, so expiry, alerts, replies, closing
 * and the 30-day purge all work as for a workflow handoff.
 */
@Component
public class OwnerChats {
    private static final Logger log = LoggerFactory.getLogger(OwnerChats.class);
    public static final int MAX_PHOTO_BYTES = 5 * 1024 * 1024;
    public static final int MAX_PHOTOS_PER_CHAT = 50;
    public static final String DEFAULT_QUESTION = "Hi! Please share the price and details of this.";

    private final ConnectRepositories.Conversations conversations;
    private final ConnectRepositories.ConversationMessages messages;
    private final ConnectRepositories.Executions executions;
    private final ConnectRepositories.Tasks tasks;
    private final ConnectRepositories.ChatPhotos photos;
    private final CatalogService catalog;
    private final TransferService transfers;
    private final SecretCipher cipher;
    private final UserRepository users;
    private final HandoffAlerts alerts;
    private final Clock clock;
    private final MeterRegistry metrics;

    public OwnerChats(ConnectRepositories.Conversations conversations, ConnectRepositories.ConversationMessages messages, ConnectRepositories.Executions executions,
                      ConnectRepositories.Tasks tasks, ConnectRepositories.ChatPhotos photos, CatalogService catalog, TransferService transfers,
                      SecretCipher cipher, UserRepository users, HandoffAlerts alerts, Clock clock, MeterRegistry metrics) {
        this.conversations = conversations; this.messages = messages; this.executions = executions; this.tasks = tasks; this.photos = photos;
        this.catalog = catalog; this.transfers = transfers; this.cipher = cipher; this.users = users; this.alerts = alerts;
        this.clock = clock; this.metrics = metrics;
    }

    /** Is this body an "Ask about this" from the Shop? */
    public static boolean isAsk(Map<String, Object> body) {
        return "bask".equals(body.get("kind")) && body.get("bask") instanceof Map<?, ?> a && a.get("id") != null;
    }

    /** An image the team could look at (photos only; videos, voice notes and documents are not stored). */
    public static boolean isPhoto(Map<String, Object> body) {
        Object t = body.get("transferId"), m = body.get("mimeType");
        return t != null && m != null && Set.of("image/jpeg", "image/png", "image/webp").contains(String.valueOf(m).toLowerCase(Locale.ROOT))
                && !Boolean.TRUE.equals(body.get("viewOnce")) && !Boolean.TRUE.equals(body.get("sticker"));
    }

    /**
     * "Ask about this": the customer's question goes to the team with the product attached. The first time, the customer
     * gets the product's current details straight away and is told the team will answer here.
     */
    public List<Map<String, Object>> ask(BusinessMessenger.Agent agent, UUID customer, Map<String, Object> body, Instant now) {
        BusinessAccount b = agent.account();
        Map<?, ?> a = (Map<?, ?>) body.get("bask");
        Map<String, Object> item = catalog.publishedItem(b.getOrgId(), String.valueOf(a.get("id")));
        if (item == null) return List.of(ConversationEngine.textBody("Sorry, that item isn't available any more. Open the Shop again to see what " + b.getDisplayName() + " has now."));
        String question = cut(Objects.toString(body.get("text"), "").trim(), 1000);
        if (question.isEmpty()) question = DEFAULT_QUESTION;
        String name = String.valueOf(item.get("name"));
        Opened o = open(b, customer, "Question about " + name, now);
        keep(o.conv, "IN", Map.of("text", question, "item", itemRef(item)), now);
        metrics.counter("exiwave.connect.chat.ask").increment();
        if (!o.created) return List.of();   // someone from the team is already on this chat
        return List.of(card(item), ConversationEngine.textBody("Thanks! Your question about \"" + name + "\" is with the " + b.getDisplayName()
                + " team. They'll reply in this chat."));
    }

    /** A photo from the customer: kept for the team (in an existing team chat, or a new one). */
    public List<Map<String, Object>> photo(BusinessMessenger.Agent agent, UUID customer, Map<String, Object> body, boolean startChat, Instant now) {
        BusinessAccount b = agent.account();
        Conversation existing = conversations.findOpen(b.getId(), customer).filter(c -> c.getStatus() == ConversationStatus.HANDOFF).orElse(null);
        if (existing == null && !startChat) return null;
        byte[] data = fetch(agent, body);
        String caption = cut(Objects.toString(body.get("text"), "").trim(), 1000);
        if (data == null) {
            if (existing == null) return List.of(ConversationEngine.textBody("Sorry, that photo couldn't be opened. Please send it again as a JPG or PNG photo (up to 5 MB)."));
            keep(existing, "IN", Map.of("text", "[A photo that couldn't be opened — ask the customer to send it again]"), now);
            return List.of();
        }
        Opened o = existing != null ? new Opened(existing, false) : open(b, customer, "Photo from a customer", now);
        if (photos.countByConversationId(o.conv.getId()) >= MAX_PHOTOS_PER_CHAT) {
            keep(o.conv, "IN", Map.of("text", "[More photos than this chat keeps — open the chat in the app to see them]"), now);
            return List.of();
        }
        ChatPhoto p = photos.save(new ChatPhoto(b.getOrgId(), o.conv.getId(), CatalogImageService.sniff(data), data.length, cipher.encryptBytes(data), now));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("text", caption);
        m.put("photoId", p.getId().toString());
        keep(o.conv, "IN", m, now);
        metrics.counter("exiwave.connect.chat.photo").increment();
        if (!o.created) return List.of();
        return List.of(ConversationEngine.textBody("Thanks, we got your photo! The " + b.getDisplayName() + " team will reply in this chat."));
    }

    // ------------------------------------------------------------------ ending a chat politely

    public static final String END_YES = "__end_yes", END_NO = "__end_no", END_TOKEN_PREFIX = "end:";
    public static final java.time.Duration END_ANSWER_WAIT = java.time.Duration.ofHours(24);
    private static final Set<String> END_COMMANDS = Set.of("end chat", "close chat", "end the chat", "close the chat", "stop chat", "end conversation",
            "close conversation", "exit chat", "chat end", "chat band karo", "chat band");

    /** "End chat" typed or tapped by the customer (the app's "End chat" sends exactly that). */
    public static boolean isEndCommand(String text) {
        if (text == null) return false;
        String t = text.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N} ]", " ").replaceAll("\\s+", " ").trim();
        return END_COMMANDS.contains(t);
    }

    /** The question the team sends: "Anything else, or shall we close this chat?" with two buttons. */
    public static Map<String, Object> askToEndBody(String businessName, UUID conversationId) {
        String q = "Is there anything else " + businessName + " can help you with? If you're all set, we'll close this chat.";
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("text", q);
        payload.put("buttons", List.of(Map.of("id", END_YES, "label", "All done, close chat"), Map.of("id", END_NO, "label", "I still need help")));
        payload.put("token", END_TOKEN_PREFIX + conversationId);
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("kind", "bbuttons");
        b.put("text", q + "\n\n1. All done, close chat\n2. I still need help");
        b.put("bbuttons", payload);
        return b;
    }

    public static String thanks(String businessName) {
        return "Thank you for chatting with " + businessName + "! 🙏 This chat is now closed. Send Hi any time you need us.";
    }

    /** The customer ends the chat (typed "End chat", the app's End chat, or "All done" when the team asked). */
    public List<Map<String, Object>> customerEnds(BusinessAccount b, UUID customer, Instant now) {
        Conversation conv = conversations.findOpen(b.getId(), customer).orElse(null);
        if (conv != null) {
            if (conv.getStatus() == ConversationStatus.HANDOFF) keep(conv, "IN", Map.of("text", "[The customer ended the chat]"), now);
            end(conv, conv.getStatus() == ConversationStatus.HANDOFF ? ConversationStatus.CLOSED : ConversationStatus.ENDED, "CUSTOMER_ENDED", "The customer ended the chat.", now);
        }
        metrics.counter("exiwave.connect.chat.ended", "by", "customer").increment();
        return List.of(ConversationEngine.textBody(thanks(b.getDisplayName())));
    }

    /** "I still need help" after the team asked: the chat stays with the team. */
    public List<Map<String, Object>> customerContinues(BusinessAccount b, UUID customer, Instant now) {
        Conversation conv = conversations.findOpen(b.getId(), customer).filter(c -> c.getStatus() == ConversationStatus.HANDOFF).orElse(null);
        if (conv == null) return List.of(ConversationEngine.textBody("Send Hi to see how " + b.getDisplayName() + " can help."));
        keep(conv, "IN", Map.of("text", "[The customer still needs help]"), now);
        conv.setEndAskedAt(null).setLastInboundAt(now).setExpiresAt(now.plus(BusinessChatRuntime.HANDOFF_EXPIRY));
        conversations.save(conv);
        return List.of(ConversationEngine.textBody("No problem! The " + b.getDisplayName() + " team will keep helping you here."));
    }

    /** The team asked and the customer never answered: closed with a thank-you (returns the message to send). */
    public Map<String, Object> closeUnanswered(BusinessAccount b, Conversation conv, Instant now) {
        String msg = "We haven't heard back, so we've closed this chat. Thank you for contacting " + b.getDisplayName() + "! Send Hi any time you need us.";
        keep(conv, "OUT", Map.of("text", msg), now);
        end(conv, ConversationStatus.CLOSED, "NO_ANSWER_TO_END", "Closed automatically: the customer didn't answer whether they needed more help.", now);
        metrics.counter("exiwave.connect.chat.ended", "by", "timeout").increment();
        return ConversationEngine.textBody(msg);
    }

    private void end(Conversation conv, ConversationStatus to, String reason, String resolution, Instant now) {
        conv.setEndAskedAt(null).close(to, reason, now);
        conversations.saveAndFlush(conv);
        if (conv.getHandoffTaskId() != null) tasks.findById(conv.getHandoffTaskId()).filter(t -> t.getStatus() == TaskStatus.OPEN).ifPresent(t -> {
            t.setStatus(TaskStatus.RESOLVED).setResolution(resolution).setUpdatedAt(now);
            tasks.save(t);
        });
        if (conv.getExecutionId() != null) executions.findById(conv.getExecutionId()).filter(ex -> !ex.getStatus().terminal()).ifPresent(ex -> {
            ex.setStatus(ExecutionStatus.SUCCEEDED).setFinishedAt(now);
            executions.save(ex);
        });
    }

    /** The photo bytes, decrypted end-to-end (they are encrypted for the business's device) and checked to be a real photo. */
    private byte[] fetch(BusinessMessenger.Agent agent, Map<String, Object> body) {
        try {
            if (body.get("size") instanceof Number n && n.longValue() > MAX_PHOTO_BYTES + Nacl.TAG) return null;
            UUID id = UUID.fromString(String.valueOf(body.get("transferId")));
            byte[] raw = transfers.download(agent.principal(), id).data();
            if (raw.length > MAX_PHOTO_BYTES + Nacl.TAG) return null;
            byte[] plain = raw;
            if (body.get("mediaKey") != null) {
                plain = Nacl.secretboxOpen(raw, Base64.getDecoder().decode(String.valueOf(body.get("mediaNonce"))), Base64.getDecoder().decode(String.valueOf(body.get("mediaKey"))));
                if (plain == null) return null;
            }
            return plain.length <= MAX_PHOTO_BYTES && CatalogImageService.sniff(plain) != null ? plain : null;
        } catch (RuntimeException e) {
            log.info("customer photo not stored: {}", e.getClass().getSimpleName());
            return null;
        }
    }

    private record Opened(Conversation conv, boolean created) {}

    /** The open team chat, or a new one (ending any assistant chat in progress); the team is alerted. */
    private Opened open(BusinessAccount b, UUID customer, String title, Instant now) {
        Conversation cur = conversations.findOpen(b.getId(), customer).orElse(null);
        if (cur != null && cur.getStatus() == ConversationStatus.HANDOFF) {
            cur.setLastInboundAt(now).setExpiresAt(now.plus(BusinessChatRuntime.HANDOFF_EXPIRY));
            conversations.save(cur);
            return new Opened(cur, false);
        }
        if (cur != null) {   // the customer left the assistant's menu to ask the team
            cur.close(ConversationStatus.ENDED, "ASKED_TEAM", now);
            conversations.saveAndFlush(cur);
            if (cur.getExecutionId() != null) executions.findById(cur.getExecutionId()).filter(ex -> !ex.getStatus().terminal()).ifPresent(ex -> {
                ex.setStatus(ExecutionStatus.SUCCEEDED).setFinishedAt(now);
                executions.save(ex);
            });
        }
        String who = users.findById(customer).map(u -> u.getDisplayName()).filter(s -> s != null && !s.isBlank()).orElse("A customer");
        ConnectTask t = tasks.save(ConnectTask.create().setOrgId(b.getOrgId()).setKind(TaskKind.SUPPORT_TICKET).setTitle(cut(title, 200))
                .setDetails(cut(who + " wrote to " + b.getDisplayName() + " from the Shop. Reply to them from Conversations; resolving this task ends the chat.", 2000))
                .setPriority("NORMAL").setStatus(TaskStatus.OPEN).setCreatedAt(now).setUpdatedAt(now));
        Conversation c = Conversation.create().setOrgId(b.getOrgId()).setBusinessAccountId(b.getId()).setCustomerUserId(customer)
                .setStatus(ConversationStatus.HANDOFF).setHandoffTaskId(t.getId()).setStartedAt(now).setLastInboundAt(now)
                .setExpiresAt(now.plus(BusinessChatRuntime.HANDOFF_EXPIRY)).setHandoffAt(now);
        conversations.saveAndFlush(c);
        alerts.handedOver(b, c);
        return new Opened(c, true);
    }

    private void keep(Conversation conv, String direction, Map<String, Object> body, Instant now) {
        messages.save(new ConversationMessage(conv.getId(), direction, null, cipher.encrypt(Json.write(body)), now));
    }

    /** What the team sees of the asked-about product (as it was when asked). */
    static Map<String, Object> itemRef(Map<String, Object> item) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (String k : List.of("id", "name", "price", "currency", "imageUrl", "availability", "category")) if (item.get(k) != null) m.put(k, item.get(k));
        return m;
    }

    /** A product card the customer's app shows with photo and price (same shape the workflow's product details use). */
    public static Map<String, Object> card(Map<String, Object> item) {
        Map<String, Object> c = new LinkedHashMap<>();
        for (String k : List.of("id", "name", "description", "category", "type", "availability", "price", "currency", "imageUrl")) if (item.get(k) != null) c.put(k, item.get(k));
        StringBuilder text = new StringBuilder(String.valueOf(item.get("name")));
        if (item.get("price") != null) text.append(" — ").append(item.get("currency") == null ? "" : item.get("currency") + " ").append(item.get("price"));
        if (item.get("description") != null) text.append("\n").append(item.get("description"));
        if ("OUT_OF_STOCK".equals(item.get("availability"))) text.append("\nCurrently out of stock.");
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("kind", "bcard");
        b.put("text", text.toString());
        b.put("bcard", c);
        return b;
    }

    private static String cut(String s, int n) { return s == null ? "" : s.length() > n ? s.substring(0, n) : s; }

    /** Clock for callers outside the runtime (console sending a product). */
    Instant now() { return clock.instant(); }
}
