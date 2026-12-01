package com.exiwave.connect.conversation;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.business.BusinessMessenger;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.integration.SecretCipher;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.web.ConnectDtos.UserRef;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * Console side of business chats: the list of conversations, and the handoff inbox where a team member reads a
 * handed-off chat, answers as the business, and closes it (which hands the chat back to the assistant).
 * Viewing, replying and closing are audited; the audit never contains message text.
 */
@Service
public class ConversationService {
    public record ConversationView(UUID id, UUID businessAccountId, String businessName, UserRef customer, UUID workflowId, String workflowName,
                                   int versionNo, UUID executionId, ConversationStatus status, String endReason, int turns, UUID handoffTaskId,
                                   Instant startedAt, Instant lastInboundAt, Instant lastOutboundAt, Instant expiresAt, Instant endedAt, Instant endAskedAt,
                                   Instant handoffAt) {}
    /** {@code item}: the product the customer asked about (or the team sent); {@code photoId}: a photo the customer sent. */
    public record MessageView(UUID id, String direction, UserRef author, String text, Instant at, Map<String, Object> item, String photoId) {}
    public record SendProductRequest(@NotBlank @Size(max = 64) String itemId) {}
    public record PhotoData(String contentType, byte[] data) {}
    public record ConversationDetail(ConversationView conversation, List<MessageView> messages, boolean canReply) {}
    public record ReplyRequest(@NotBlank @Size(max = 2000) String text) {}
    public record CloseRequest(@Size(max = 500) String message) {}
    public record Counts(long active, long handoff) {}

    private final ConnectAccess access;
    private final ConnectRepositories.Conversations conversations;
    private final ConnectRepositories.ConversationMessages messages;
    private final ConnectRepositories.BusinessAccounts businesses;
    private final ConnectRepositories.Workflows workflows;
    private final ConnectRepositories.Tasks tasks;
    private final BusinessMessenger messenger;
    private final SecretCipher cipher;
    private final UserDirectory directory;
    private final AuditService audit;
    private final Clock clock;
    private final ConnectRepositories.ChatPhotos photos;
    private final com.exiwave.connect.catalog.CatalogService catalog;
    private com.exiwave.connect.inbox.InboxService inbox;

    @org.springframework.beans.factory.annotation.Autowired
    void setInbox(@org.springframework.context.annotation.Lazy com.exiwave.connect.inbox.InboxService inbox) { this.inbox = inbox; }

    public ConversationService(ConnectAccess access, ConnectRepositories.Conversations conversations, ConnectRepositories.ConversationMessages messages,
                               ConnectRepositories.BusinessAccounts businesses, ConnectRepositories.Workflows workflows, ConnectRepositories.Tasks tasks,
                               BusinessMessenger messenger, SecretCipher cipher, UserDirectory directory, AuditService audit, Clock clock,
                               ConnectRepositories.ChatPhotos photos, com.exiwave.connect.catalog.CatalogService catalog) {
        this.photos = photos;
        this.catalog = catalog;
        this.access = access;
        this.conversations = conversations;
        this.messages = messages;
        this.businesses = businesses;
        this.workflows = workflows;
        this.tasks = tasks;
        this.messenger = messenger;
        this.cipher = cipher;
        this.directory = directory;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public PageResponse<ConversationView> list(AuthenticatedUser me, UUID orgId, ConversationStatus status, UUID businessAccountId, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        var p = conversations.findAll((r, q, cb) -> {
            List<jakarta.persistence.criteria.Predicate> ps = new ArrayList<>();
            ps.add(cb.equal(r.get("orgId"), ctx.orgId()));
            if (status != null) ps.add(cb.equal(r.get("status"), status));
            if (businessAccountId != null) ps.add(cb.equal(r.get("businessAccountId"), businessAccountId));
            Set<UUID> depts = inbox.visibleDepartments(ctx);   // null = every department (managers)
            if (depts != null) ps.add(cb.or(cb.isNull(r.get("departmentId")), cb.equal(r.get("assigneeUserId"), ctx.userId()),
                    depts.isEmpty() ? cb.disjunction() : r.get("departmentId").in(depts)));
            return cb.and(ps.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "lastInboundAt")));
        Names n = names(p.getContent());
        return PageResponse.from(p, c -> view(c, n));
    }

    @Transactional(readOnly = true)
    public Counts counts(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        return new Counts(conversations.countByOrgIdAndStatus(ctx.orgId(), ConversationStatus.ACTIVE), conversations.countByOrgIdAndStatus(ctx.orgId(), ConversationStatus.HANDOFF));
    }

    /** Opening a conversation shows its handoff messages (if any) and is audited. */
    @Transactional
    public ConversationDetail get(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        Conversation c = load(ctx, id);
        List<ConversationMessage> rows = new ArrayList<>(messages.findTop200ByConversationIdOrderByCreatedAtDesc(c.getId()));
        Collections.reverse(rows);
        Map<UUID, UserRef> authors = directory.refs(rows.stream().map(ConversationMessage::getAuthorUserId).filter(Objects::nonNull).toList());
        List<MessageView> out = new ArrayList<>();
        for (ConversationMessage m : rows) {
            String text;
            Map<String, Object> item = null;
            String photoId = null;
            try {
                Map<String, Object> body = Json.map(cipher.decrypt(m.getBodyEnc()));
                text = String.valueOf(body.getOrDefault("text", ""));
                if (body.get("item") instanceof Map<?, ?> it) {
                    item = new LinkedHashMap<>();
                    for (Map.Entry<?, ?> e : it.entrySet()) item.put(String.valueOf(e.getKey()), e.getValue());
                }
                if (body.get("photoId") != null) photoId = String.valueOf(body.get("photoId"));
            } catch (RuntimeException e) {
                text = "[unreadable]";
            }
            out.add(new MessageView(m.getId(), m.getDirection(), m.getAuthorUserId() == null ? null : authors.get(m.getAuthorUserId()), text, m.getCreatedAt(), item, photoId));
        }
        if (!out.isEmpty()) audit.recordOrg(orgId, me.userId(), me.deviceId(), "CONVERSATION_VIEWED", "conversation", id.toString(), "SUCCESS", out.size() + " messages");
        boolean canReply = c.getStatus() == ConversationStatus.HANDOFF && ctx.can(Permission.TASK_MANAGE);
        return new ConversationDetail(view(c, names(List.of(c))), out, canReply);
    }

    /** A team member answers a handed-off chat as the business. */
    @Transactional
    public ConversationDetail reply(AuthenticatedUser me, UUID orgId, UUID id, ReplyRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Conversation c = load(ctx, id);
        if (c.getStatus() != ConversationStatus.HANDOFF) throw ApiException.invalidState("Only chats handed to your team can be answered here; the assistant handles the others.");
        inbox.requireCanAnswer(ctx, c.getId());
        BusinessAccount b = businesses.findById(c.getBusinessAccountId()).orElseThrow(() -> ApiException.notFound("Business account"));
        if (b.getStatus() != BusinessStatus.ACTIVE) throw ApiException.invalidState("This business account is not active.");
        String text = req.text().trim();
        Instant now = clock.instant();
        BusinessMessenger.Outcome o = messenger.send(messenger.agent(b), c.getCustomerUserId(), List.of(ConversationEngine.textBody(text)));
        if (o == BusinessMessenger.Outcome.NOT_ALLOWED)
            throw new ApiException(ErrorCode.COMMUNICATION_NOT_ALLOWED, "The customer's privacy settings don't allow this message (they last wrote more than 24 hours ago, or blocked the business).");
        if (o == BusinessMessenger.Outcome.NO_DEVICES) throw ApiException.invalidState("The customer has no device that can receive messages right now.");
        messages.save(new ConversationMessage(c.getId(), "OUT", me.userId(), cipher.encrypt(Json.write(Map.of("text", text))), now));
        c.setLastOutboundAt(now).setExpiresAt(now.plus(BusinessChatRuntime.HANDOFF_EXPIRY));
        conversations.save(c);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CONVERSATION_REPLIED", "conversation", id.toString(), "SUCCESS", null);
        inbox.onStaffReply(ctx, c.getId(), now);
        return get(me, orgId, id);
    }

    /** The team sends one of the business's published products as a card (photo, price, details) into the chat. */
    @Transactional
    public ConversationDetail sendProduct(AuthenticatedUser me, UUID orgId, UUID id, SendProductRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Conversation c = load(ctx, id);
        if (c.getStatus() != ConversationStatus.HANDOFF) throw ApiException.invalidState("Only chats handed to your team can be answered here; the assistant handles the others.");
        inbox.requireCanAnswer(ctx, c.getId());
        BusinessAccount b = businesses.findById(c.getBusinessAccountId()).orElseThrow(() -> ApiException.notFound("Business account"));
        if (b.getStatus() != BusinessStatus.ACTIVE) throw ApiException.invalidState("This business account is not active.");
        Map<String, Object> item = catalog.publishedItem(ctx.orgId(), req.itemId());
        if (item == null) throw ApiException.badRequest("Choose a published product from your Product Catalog.");
        Instant now = clock.instant();
        BusinessMessenger.Outcome o = messenger.send(messenger.agent(b), c.getCustomerUserId(), List.of(OwnerChats.card(item)));
        if (o == BusinessMessenger.Outcome.NOT_ALLOWED)
            throw new ApiException(ErrorCode.COMMUNICATION_NOT_ALLOWED, "The customer's privacy settings don't allow this message (they last wrote more than 24 hours ago, or blocked the business).");
        if (o == BusinessMessenger.Outcome.NO_DEVICES) throw ApiException.invalidState("The customer has no device that can receive messages right now.");
        Map<String, Object> kept = new LinkedHashMap<>();
        kept.put("text", "");
        kept.put("item", OwnerChats.itemRef(item));
        messages.save(new ConversationMessage(c.getId(), "OUT", me.userId(), cipher.encrypt(Json.write(kept)), now));
        c.setLastOutboundAt(now).setExpiresAt(now.plus(BusinessChatRuntime.HANDOFF_EXPIRY));
        conversations.save(c);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CONVERSATION_REPLIED", "conversation", id.toString(), "SUCCESS", "product");
        inbox.onStaffReply(ctx, c.getId(), now);
        return get(me, orgId, id);
    }

    /**
     * The polite way to finish: asks the customer "anything else, or shall we close this chat?" with two buttons. "All done"
     * closes it with a thank-you; "I still need help" (or writing again) keeps it with the team; no answer in 24 hours
     * closes it with a thank-you.
     */
    @Transactional
    public ConversationDetail askToEnd(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Conversation c = load(ctx, id);
        if (c.getStatus() != ConversationStatus.HANDOFF) throw ApiException.invalidState("Only chats your team is handling can be closed this way.");
        inbox.requireCanAnswer(ctx, c.getId());
        BusinessAccount b = businesses.findById(c.getBusinessAccountId()).orElseThrow(() -> ApiException.notFound("Business account"));
        Instant now = clock.instant();
        BusinessMessenger.Outcome o = messenger.send(messenger.agent(b), c.getCustomerUserId(), List.of(OwnerChats.askToEndBody(b.getDisplayName(), c.getId())));
        if (o == BusinessMessenger.Outcome.NOT_ALLOWED)
            throw new ApiException(ErrorCode.COMMUNICATION_NOT_ALLOWED, "The customer last wrote more than 24 hours ago, so ExiWave can't message them. Use \"End chat now\" instead.");
        if (o == BusinessMessenger.Outcome.NO_DEVICES) throw ApiException.invalidState("The customer has no device that can receive messages right now. Use \"End chat now\" instead.");
        messages.save(new ConversationMessage(c.getId(), "OUT", me.userId(), cipher.encrypt(Json.write(Map.of("text",
                "Is there anything else " + b.getDisplayName() + " can help you with? If you're all set, we'll close this chat.  [All done, close chat] [I still need help]"))), now));
        c.setEndAskedAt(now).setLastOutboundAt(now);
        conversations.save(c);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CONVERSATION_END_ASKED", "conversation", id.toString(), "SUCCESS", null);
        return get(me, orgId, id);
    }

    /** A photo the customer sent in this chat (team members who can see the chat). */
    @Transactional(readOnly = true)
    public PhotoData photo(AuthenticatedUser me, UUID orgId, UUID id, UUID photoId) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        Conversation c = load(ctx, id);
        ChatPhoto p = photos.findByIdAndConversationId(photoId, c.getId()).orElseThrow(() -> ApiException.notFound("Photo"));
        return new PhotoData(p.getContentType(), cipher.decryptBytes(p.getDataEnc()));
    }

    /** Ends the handoff: the linked task is resolved and the assistant answers the customer's next message. */
    @Transactional
    public ConversationDetail close(AuthenticatedUser me, UUID orgId, UUID id, CloseRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Conversation c = load(ctx, id);
        if (!c.getStatus().open()) throw ApiException.invalidState("The conversation is already closed.");
        if (c.getStatus() == ConversationStatus.HANDOFF) inbox.requireCanAnswer(ctx, c.getId());
        Instant now = clock.instant();
        String note = req == null || req.message() == null ? "" : req.message().trim();
        if (!note.isEmpty()) {
            BusinessAccount b = businesses.findById(c.getBusinessAccountId()).orElseThrow(() -> ApiException.notFound("Business account"));
            if (messenger.send(messenger.agent(b), c.getCustomerUserId(), List.of(ConversationEngine.textBody(note))) == BusinessMessenger.Outcome.SENT)
                messages.save(new ConversationMessage(c.getId(), "OUT", me.userId(), cipher.encrypt(Json.write(Map.of("text", note))), now));
        }
        if (c.getHandoffTaskId() != null) tasks.findById(c.getHandoffTaskId()).filter(t -> t.getStatus() == TaskStatus.OPEN).ifPresent(t -> {
            t.setStatus(TaskStatus.RESOLVED).setResolution("Chat closed from Conversations.").setResolvedBy(me.userId()).setUpdatedAt(now);
            tasks.save(t);
        });
        conversations.save(c.setEndAskedAt(null).close(ConversationStatus.CLOSED, "CLOSED_BY_TEAM", now));
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CONVERSATION_CLOSED", "conversation", id.toString(), "SUCCESS", null);
        inbox.onClosed(ctx, c.getId(), now);
        return get(me, orgId, id);
    }

    // ------------------------------------------------------------------ helpers

    private Conversation load(OrgContext ctx, UUID id) {
        Conversation c = conversations.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Conversation"));
        inbox.requireVisible(ctx, id);   // department access (hidden as not found)
        return c;
    }

    private record Names(Map<UUID, String> businesses, Map<UUID, String> workflows, Map<UUID, UserRef> customers) {}

    private Names names(List<Conversation> cs) {
        Map<UUID, String> b = new HashMap<>();
        businesses.findAllById(cs.stream().map(Conversation::getBusinessAccountId).distinct().toList()).forEach(x -> b.put(x.getId(), x.getDisplayName()));
        Map<UUID, String> w = new HashMap<>();
        List<UUID> wfIds = cs.stream().map(Conversation::getWorkflowId).filter(Objects::nonNull).distinct().toList();
        if (!wfIds.isEmpty()) workflows.findByIdIn(wfIds).forEach(x -> w.put(x.getId(), x.getName()));
        Map<UUID, UserRef> u = new HashMap<>();
        // Staff see the customer's name, never their phone number.
        directory.refs(cs.stream().map(Conversation::getCustomerUserId).distinct().toList()).forEach((k, v) -> u.put(k, new UserRef(v.userId(), v.displayName(), null)));
        return new Names(b, w, u);
    }

    private static ConversationView view(Conversation c, Names n) {
        return new ConversationView(c.getId(), c.getBusinessAccountId(), n.businesses().get(c.getBusinessAccountId()),
                n.customers().getOrDefault(c.getCustomerUserId(), new UserRef(c.getCustomerUserId(), null, null)), c.getWorkflowId(), c.getWorkflowId() == null ? null : n.workflows().get(c.getWorkflowId()),
                c.getVersionNo(), c.getExecutionId(), c.getStatus(), c.getEndReason(), c.getTurns(), c.getHandoffTaskId(), c.getStartedAt(), c.getLastInboundAt(),
                c.getLastOutboundAt(), c.getExpiresAt(), c.getEndedAt(), c.getEndAskedAt(), c.getHandoffAt());
    }
}
