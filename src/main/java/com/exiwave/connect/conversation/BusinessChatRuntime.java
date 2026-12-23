package com.exiwave.connect.conversation;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.connect.ConnectProperties;
import com.exiwave.connect.business.BusinessMessenger;
import com.exiwave.connect.catalog.CatalogService;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.engine.ExecutionContext;
import com.exiwave.connect.engine.NodeFailure;
import com.exiwave.connect.engine.NodeHandlers;
import com.exiwave.connect.engine.NodeHandlers.NodeResult;
import com.exiwave.connect.integration.SecretCipher;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import com.exiwave.connect.workflow.WorkflowService;
import com.exiwave.identity.UserRepository;
import com.exiwave.messaging.DeliveryState;
import com.exiwave.messaging.MessagingService;
import com.exiwave.messaging.dto.MessagingDtos.*;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Milestone 3: the live business chat. Customers message a business account like any person; its hosted agent device
 * (decision D-2) receives the end-to-end encrypted message here, the matching published conversation workflow
 * answers through {@link ConversationEngine}, and the replies go back sealed to each of the customer's devices.
 *
 * <p>Routing of a customer message, first match wins:</p>
 * <ol>
 *   <li>a chat that is waiting for this customer (menu tap, answer to a question) continues — on the workflow version
 *       it started with, even if a newer one was published since;</li>
 *   <li>a handed-off chat stays with the team (the message is kept for the console; the bot stays quiet);</li>
 *   <li>a menu tap with no waiting chat: Main menu → the entry greeting workflow; a catalog item → a Catalog
 *       Selection workflow; anything else → "that menu has expired";</li>
 *   <li>"menu" / "0" → the entry greeting workflow; then keyword workflows; then greeting workflows; then an Any
 *       Message workflow;</li>
 *   <li>otherwise a short fallback that offers the main menu.</li>
 * </ol>
 *
 * <p>Delivery is at-least-once and ordered per business: one worker per business at a time (a transaction-scoped
 * Postgres advisory lock, so several API instances are safe), one customer message per transaction, acknowledged in
 * the same transaction as the replies it caused. A message that cannot be processed is acknowledged and counted
 * rather than retried forever.</p>
 *
 * <p>What is stored: the conversation's working state (encrypted), run history with step and branch names only (no
 * message text, no answers), and — only after a handoff to a person — the messages of that chat, encrypted, for
 * the team to read; they are deleted 30 days after the chat closes.</p>
 */
@Service
public class BusinessChatRuntime {
    private static final Logger log = LoggerFactory.getLogger(BusinessChatRuntime.class);
    public static final Duration IDLE_EXPIRY = Duration.ofHours(24);
    public static final Duration HANDOFF_EXPIRY = Duration.ofDays(7);
    public static final Duration REPLY_WINDOW = Duration.ofHours(24);
    public static final Duration HANDOFF_RETENTION = Duration.ofDays(30);
    public static final int MAX_INBOUND_TEXT = 2000;
    static final int PER_CUSTOMER_PER_MINUTE = 20;
    private static final int DRAIN_BUDGET = 200;
    private static final Set<String> SYSTEM_TYPES = Set.of("receipt", "group-event", "read-self");
    private static final SecureRandom RANDOM = new SecureRandom();

    private final ConnectRepositories.BusinessAccounts businesses;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectRepositories.Workflows workflows;
    private final ConnectRepositories.Versions versions;
    private final ConnectRepositories.Executions executions;
    private final ConnectRepositories.NodeExecutions nodeRuns;
    private final ConnectRepositories.Conversations conversations;
    private final ConnectRepositories.ConversationMessages messages;
    private final ConnectRepositories.Tasks tasks;
    private final BusinessMessenger messenger;
    private final MessagingService messaging;
    private final NodeHandlers handlers;
    private final com.exiwave.connect.alerts.AlertService alerts;
    private final CatalogService catalog;
    private final SecretCipher cipher;
    private final UserRepository users;
    private final RateLimiter rateLimiter;
    private final NamedParameterJdbcTemplate jdbc;
    private final TransactionTemplate tx;
    /** 11 Dec: to re-read the business after a message is picked up (see processOne). */
    @jakarta.persistence.PersistenceContext private jakarta.persistence.EntityManager em;
    private final ConnectProperties props;
    private final Clock clock;
    private final MeterRegistry metrics;
    /**
     * 23 Dec (workflow audit F1): a pool of chat workers. It used to be ONE thread for every business on ExiWave, so a
     * business whose API was slow made every other business's customers wait. One business is still handled by one
     * worker at a time (customers' messages stay in order); different businesses run side by side.
     */
    @org.springframework.beans.factory.annotation.Value("${exiwave.connect.chat.workers:8}") private int chatWorkers = 8;
    private volatile ExecutorService worker;
    /** Businesses with messages waiting for a worker, and businesses a worker is draining right now. */
    private final Set<UUID> scheduled = ConcurrentHashMap.newKeySet();
    private final Set<UUID> running = ConcurrentHashMap.newKeySet();
    /** An outside call this thread's current turn paused for (set by apply, taken by drain). */
    private static final ThreadLocal<PendingCall> PENDING = new ThreadLocal<>();
    /** A call started longer ago than this is treated as interrupted (the server stopped mid-call). */
    static final Duration CALL_STALE = Duration.ofMinutes(2);
    /** agent device id → business account id; refreshed by the poll loop. */
    private volatile Map<UUID, UUID> agentDevices = Map.of();
    /** Parsed definitions of immutable published versions; the 500 most recently used are kept (23 Dec, audit F10). */
    private final Map<UUID, WorkflowDefinition> definitions = java.util.Collections.synchronizedMap(new LinkedHashMap<>(64, 0.75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<UUID, WorkflowDefinition> e) { return size() > DEFINITION_CACHE; }
    });
    static final int DEFINITION_CACHE = 500;

    private final com.exiwave.connect.trust.TrustGate trust;

    private final HandoffAlerts handoffAlerts;
    private final OwnerChats ownerChats;
    @org.springframework.beans.factory.annotation.Autowired @org.springframework.context.annotation.Lazy
    private com.exiwave.connect.messaging.BusinessMessaging businessMessaging;
    private final ConnectRepositories.ChatPhotos chatPhotos;

    public BusinessChatRuntime(ConnectRepositories.BusinessAccounts businesses, ConnectRepositories.Organizations orgs, ConnectRepositories.Workflows workflows,
                               ConnectRepositories.Versions versions, ConnectRepositories.Executions executions, ConnectRepositories.NodeExecutions nodeRuns,
                               ConnectRepositories.Conversations conversations, ConnectRepositories.ConversationMessages messages, ConnectRepositories.Tasks tasks,
                               BusinessMessenger messenger, MessagingService messaging, NodeHandlers handlers, CatalogService catalog, SecretCipher cipher,
                               UserRepository users, RateLimiter rateLimiter, NamedParameterJdbcTemplate jdbc, PlatformTransactionManager txm,
                               ConnectProperties props, Clock clock, MeterRegistry metrics, com.exiwave.connect.alerts.AlertService alerts,
                               com.exiwave.connect.trust.TrustGate trust, HandoffAlerts handoffAlerts, OwnerChats ownerChats,
                               ConnectRepositories.ChatPhotos chatPhotos) {
        this.handoffAlerts = handoffAlerts;
        this.ownerChats = ownerChats;
        this.chatPhotos = chatPhotos;
        this.trust = trust;
        this.alerts = alerts;
        this.businesses = businesses;
        this.orgs = orgs;
        this.workflows = workflows;
        this.versions = versions;
        this.executions = executions;
        this.nodeRuns = nodeRuns;
        this.conversations = conversations;
        this.messages = messages;
        this.tasks = tasks;
        this.messenger = messenger;
        this.messaging = messaging;
        this.handlers = handlers;
        this.catalog = catalog;
        this.cipher = cipher;
        this.users = users;
        this.rateLimiter = rateLimiter;
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txm);
        this.props = props;
        this.clock = clock;
        this.metrics = metrics;
    }

    @jakarta.annotation.PostConstruct
    void startWorkers() {
        int n = Math.max(1, Math.min(chatWorkers, 64));
        java.util.concurrent.atomic.AtomicInteger seq = new java.util.concurrent.atomic.AtomicInteger();
        worker = Executors.newFixedThreadPool(n, r -> { Thread t = new Thread(r, "exi-chat-" + seq.incrementAndGet()); t.setDaemon(true); return t; });
    }

    @PreDestroy
    void stop() { if (worker != null) worker.shutdown(); }

    // ------------------------------------------------------------------ scheduling

    /** Safety net and cache refresh: every business with queued messages is drained. */
    @Scheduled(fixedDelayString = "${exiwave.connect.chat.poll-interval:PT2S}", initialDelayString = "PT5S")
    public void poll() {
        if (!props.engine().enabled()) return;
        try {
            Map<UUID, UUID> map = new HashMap<>();
            jdbc.query("select id, agent_device_id from business_account where status = 'ACTIVE'", Map.of(),
                    rs -> { map.put(rs.getObject(2, UUID.class), rs.getObject(1, UUID.class)); });
            agentDevices = map;
            List<UUID> pending = jdbc.queryForList("select b.id from business_account b where b.status = 'ACTIVE' and exists (select 1 from message_delivery d "
                    + "where d.recipient_device_id = b.agent_device_id and d.state in ('QUEUED','DELIVERED'))", Map.of(), UUID.class);
            pending.forEach(this::schedule);
        } catch (RuntimeException e) {
            log.warn("chat poll failed: {}", e.toString());
        }
    }

    /** Low latency: a message queued for an agent device is processed right after its transaction commits. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onFrame(DomainEvents.RealtimeFrame f) {
        if (!"message.new".equals(f.type()) || f.deviceId() == null) return;
        UUID biz = agentDevices.get(f.deviceId());
        if (biz != null && props.engine().enabled()) schedule(biz);
    }

    private void schedule(UUID businessId) {
        scheduled.add(businessId);
        if (worker == null || !running.add(businessId)) return;   // a worker has this business; it picks the new messages up
        try {
            worker.execute(() -> {
                try {
                    scheduled.remove(businessId);
                    drain(businessId);
                } finally {
                    running.remove(businessId);
                    if (scheduled.contains(businessId)) schedule(businessId);   // arrived while draining: go again, at the back of the queue
                }
            });
        } catch (RejectedExecutionException e) {
            running.remove(businessId);
        }
    }

    /** Processes the business's queued customer messages in order. Returns how many were handled. */
    public int drain(UUID businessId) {
        int done = 0;
        while (done < DRAIN_BUDGET) {
            AtomicReference<UUID> current = new AtomicReference<>();
            Step s;
            try {
                s = tx.execute(st -> processOne(businessId, current));
                PendingCall pc = takePending();
                // the turn paused before an outside call: make it now, with nothing held, then continue the turn
                while (pc != null) pc = callAndContinue(pc);
            } catch (ChatBusy busy) {
                takePending();
                return done;   // another server is mid-call in this customer's chat: try again on the next poll
            } catch (RuntimeException e) {
                takePending();
                UUID env = current.get();
                log.error("business chat message {} for business {} failed", env, businessId, e);
                metrics.counter("exiwave.connect.chat.failed").increment();
                if (env == null) return done;
                try {
                    tx.executeWithoutResult(st -> discard(businessId, env));
                } catch (RuntimeException e2) {
                    log.error("could not discard message {}", env, e2);
                    return done;
                }
                s = Step.DONE;
            }
            if (s != Step.DONE) return done;
            done++;
        }
        schedule(businessId); // more left: yield, then continue
        return done;
    }

    private enum Step { DONE, EMPTY, BUSY, GONE }

    /** This customer's chat is waiting on an outside call made by another server; leave the message queued. */
    static final class ChatBusy extends RuntimeException {
        ChatBusy() { super("chat busy", null, false, false); }
    }

    /** What a paused turn needs to make its outside call and then continue (see {@link #callAndContinue}). */
    private record PendingCall(UUID businessId, UUID conversationId, UUID versionId, String nodeId, Instant callingAt, WorkflowExecution execution,
                               String workflowName, Map<String, Object> ctx, Map<String, Object> vars, Instant queuedAt) {}

    private static PendingCall takePending() { PendingCall p = PENDING.get(); PENDING.remove(); return p; }

    /**
     * 23 Dec (workflow audit F2): runs the outside call with no transaction or lock held, then continues the turn in a
     * short transaction. Returns the next call if the turn paused again.
     */
    private PendingCall callAndContinue(PendingCall pc) {
        Pinned p = pinned(pc.versionId());
        Node node = p == null ? null : p.def().node(pc.nodeId());
        NodeType type = node == null ? null : NodeType.parse(node.type()).orElse(null);
        NodeResult result = null;
        NodeFailure failure = null;
        Map<String, Integer> attempts = new HashMap<>();
        long t0 = System.nanoTime();
        if (type == null) failure = new NodeFailure("WAITING_STEP_GONE", "The step no longer exists.", false);
        else {
            try { result = runWithRetry(node, type, pc.execution(), pc.workflowName(), pc.ctx(), pc.vars(), attempts); }
            catch (NodeFailure f) { failure = f; }
            catch (RuntimeException e) { failure = new NodeFailure("STEP_ERROR", "The step failed unexpectedly.", false); log.warn("chat call {} failed: {}", pc.nodeId(), e.toString()); }
        }
        long ms = (System.nanoTime() - t0) / 1_000_000L;
        if (type != null) metrics.timer("exiwave.connect.chat.outside_call", "type", type.name(), "outcome", failure == null ? "ok" : "failed").record(Duration.ofMillis(ms));
        final NodeResult r = result;
        final NodeFailure f = failure;
        try {
            tx.executeWithoutResult(st -> continueCall(pc, r, f, ms, attempts));
        } catch (RuntimeException e) {
            takePending();
            log.error("business chat {} could not continue after its call", pc.conversationId(), e);
            abandonCall(pc, "CALL_CONTINUE_FAILED");
            return null;
        }
        return takePending();
    }

    private void continueCall(PendingCall pc, NodeResult r, NodeFailure f, long ms, Map<String, Integer> attempts) {
        lockWait(pc.businessId());
        Conversation conv = conversations.findById(pc.conversationId()).orElse(null);
        if (conv == null || conv.getCallingAt() == null || !conv.getCallingAt().equals(pc.callingAt())) {   // closed meanwhile (stale sweep)
            log.info("chat {} changed while its call ran; the call's result is not used", pc.conversationId());
            return;
        }
        BusinessAccount b = businesses.findById(pc.businessId()).orElse(null);
        Pinned p = pinned(pc.versionId());
        ConversationEngine.State st = state(conv);
        WorkflowExecution ex = conv.getExecutionId() == null ? null : executions.findById(conv.getExecutionId()).orElse(null);
        Instant now = clock.instant();
        if (b == null || p == null || st == null || ex == null) {
            finish(conv, ex, ConversationStatus.FAILED, "STATE_LOST", ExecutionStatus.FAILED, "CHAT_STATE_LOST", "The chat could not be continued after its call.", now);
            return;
        }
        BusinessMessenger.Agent agent = messenger.agent(b);
        LiveEffects fx = new LiveEffects(ex, pc.workflowName(), b, conv.getCustomerUserId());
        fx.attempts.putAll(attempts);
        fx.queuedAt = pc.queuedAt();
        ConversationEngine eng = new ConversationEngine(p.def(), fx, customerOf(conv.getCustomerUserId()), businessOf(b)).turnBudget(props.engine().chatTurnBudget());
        ConversationEngine.Turn turn = eng.afterCall(st, r, f, ms);
        fx.failure = eng.failure();
        conv.setCallingAt(null);
        apply(conv, ex, p.def(), turn, fx, now);
        messenger.send(agent, conv.getCustomerUserId(), turn.replies());
        recordReply(pc.businessId(), pc.queuedAt(), turn.replies());
    }

    /** The call couldn't be finished (the server stopped, or continuing failed): close the chat politely; never repeat the call. */
    private void abandonCall(PendingCall pc, String code) {
        try {
            tx.executeWithoutResult(st -> {
                lockWait(pc.businessId());
                conversations.findById(pc.conversationId()).filter(c -> c.getCallingAt() != null).ifPresent(c -> interrupted(c, code));
            });
        } catch (RuntimeException e) {
            log.error("could not close interrupted chat {}", pc.conversationId(), e);
        }
    }

    /** Closes a chat whose outside call was interrupted, tells the customer, and records whether the call may have happened. */
    private void interrupted(Conversation c, String code) {
        Instant now = clock.instant();
        WorkflowExecution ex = c.getExecutionId() == null ? null : executions.findById(c.getExecutionId()).orElse(null);
        finish(c, ex, ConversationStatus.FAILED, "ERROR", ExecutionStatus.FAILED, code,
                "The chat stopped while a step was calling an outside system; it was not repeated, so check whether it happened. The customer was asked to send their message again.", now);
        metrics.counter("exiwave.connect.chat.call_interrupted").increment();
        businesses.findById(c.getBusinessAccountId()).ifPresent(b -> {
            try { messenger.send(messenger.agent(b), c.getCustomerUserId(), List.of(ConversationEngine.textBody("Sorry — something went wrong while I was checking that. Please send your message again."))); }
            catch (RuntimeException e) { log.info("interrupted-chat apology not sent: {}", e.getClass().getSimpleName()); }
        });
    }

    /** Waits briefly for the business lock (another worker may hold it for a moment). */
    private void lockWait(UUID businessId) {
        for (int i = 0; i < 100; i++) {
            if (lock(businessId)) return;
            try { Thread.sleep(50); } catch (InterruptedException e) { Thread.currentThread().interrupt(); break; }
        }
        throw new IllegalStateException("business " + businessId + " stayed locked");
    }

    /** 23 Dec (workflow audit F3): how long the customer waited for this reply, from their message reaching ExiWave. */
    private void recordReply(UUID businessId, Instant queuedAt, List<Map<String, Object>> replies) {
        if (queuedAt == null || replies == null || replies.isEmpty()) return;
        Duration d = Duration.between(queuedAt, clock.instant());
        if (d.isNegative()) return;
        metrics.timer("exiwave.connect.chat.reply").record(d);
        if (d.compareTo(Duration.ofSeconds(3)) > 0) {
            metrics.counter("exiwave.connect.chat.reply_slow").increment();
            // counted by the CloudWatch log filter in infra/terraform/chat-alarms.tf (app metrics are not exported to CloudWatch)
            log.warn("CHAT_REPLY_SLOW business={} ms={}", businessId, d.toMillis());
        }
    }

    private boolean lock(UUID businessId) {
        Boolean ok = jdbc.queryForObject("select pg_try_advisory_xact_lock(hashtextextended(:k, 0))", Map.of("k", "connect-chat:" + businessId), Boolean.class);
        return Boolean.TRUE.equals(ok);
    }

    private Step processOne(UUID businessId, AtomicReference<UUID> current) {
        if (!lock(businessId)) return Step.BUSY;
        BusinessAccount b = businesses.findById(businessId).orElse(null);
        if (b == null) return Step.GONE;
        BusinessMessenger.Agent agent = messenger.agent(b);
        SyncResponse r = messaging.sync(agent.principal(), 1);
        if (r.envelopes().isEmpty()) return Step.EMPTY;
        InboundEnvelope env = r.envelopes().get(0);
        current.set(env.envelopeId());
        // 11 Dec (BusinessTrustIT's intermittent CI failure): the business was read BEFORE the slow key load and the
        // sync above, so a message that arrived in that gap was answered on stale state - e.g. still answering just
        // after the subscription ended, or after the business was paused/suspended or renewed. Re-read it now that
        // the message is in hand, so every decision below uses the business as it is at this moment.
        if (em != null) {
            em.refresh(b);
            agent = new BusinessMessenger.Agent(b, agent.principal(), agent.receive(), agent.send());
        }
        QUEUED_AT.set(env.sentAt());
        try { handle(agent, env); } finally { QUEUED_AT.remove(); }
        messaging.ack(agent.principal(), new AckRequest(List.of(new Ack(env.envelopeId(), DeliveryState.READ))));
        return Step.DONE;
    }

    /** The entity as it is in the database right now (see processOne / handle, 11 Dec). */
    private <T> T fresh(T entity) {
        if (em != null && entity != null && em.contains(entity)) em.refresh(entity);
        return entity;
    }

    private void discard(UUID businessId, UUID envelopeId) {
        lock(businessId);
        BusinessAccount b = businesses.findById(businessId).orElseThrow();
        messaging.ack(new com.exiwave.common.security.AuthenticatedUser(b.getUserId(), b.getAgentDeviceId(), null),
                new AckRequest(List.of(new Ack(envelopeId, DeliveryState.READ))));
    }

    // ------------------------------------------------------------------ one inbound message

    private void handle(BusinessMessenger.Agent agent, InboundEnvelope env) {
        BusinessAccount b = agent.account();
        if (SYSTEM_TYPES.contains(env.contentType()) || !MessagingService.DIRECT.equals(env.conversationType())) return;
        UUID customer = env.senderId();
        if (customer == null || customer.equals(b.getUserId())) return;
        Organization org = orgs.findById(b.getOrgId()).orElse(null);
        // Paused or suspended businesses (or organizations) answer nothing; the message is still acknowledged.
        if (org == null || org.getStatus() != OrgStatus.ACTIVE || b.getStatus() != BusinessStatus.ACTIVE) { metrics.counter("exiwave.connect.chat.inactive").increment(); return; }
        boolean media = "media".equals(env.contentType());
        if (!media && !"text".equals(env.contentType())) return; // reactions, edits, deletes, timers, votes, resend requests
        String plain = messenger.open(agent, env.ciphertext());
        if (plain == null) return;
        Map<String, Object> body = Json.map(plain);
        if (!rateLimiter.tryAcquire("connect:chat:" + b.getId() + ":" + customer, PER_CUSTOMER_PER_MINUTE, Duration.ofMinutes(1))) {
            metrics.counter("exiwave.connect.chat.rate_limited").increment();
            return;
        }
        Instant now = clock.instant();
        metrics.counter("exiwave.connect.chat.inbound").increment();

        List<Map<String, Object>> out = new ArrayList<>();
        if (firstContact(b.getId(), customer, now)) out.add(ConversationEngine.textBody(disclosure(b)));

        ConversationEngine.Inbound in = media ? null : inbound(body);
        boolean teamChat = conversations.findOpen(b.getId(), customer).filter(c -> c.getStatus() == ConversationStatus.HANDOFF).isPresent();
        List<Map<String, Object>> photoReply = (media || body.get("transferId") != null) && OwnerChats.isPhoto(body)
                ? ownerChats.photo(agent, customer, body, trust.canAnswer(b), now) : null;
        boolean endAnswer = in != null && in.choice() != null && (OwnerChats.END_YES.equals(in.choice()) || OwnerChats.END_NO.equals(in.choice()))
                && in.token() != null && in.token().startsWith(OwnerChats.END_TOKEN_PREFIX);
        String updates = in == null ? null : com.exiwave.connect.messaging.BusinessMessaging.command(in.text());
        boolean apiButton = in != null && in.choice() != null && in.token() != null && in.token().startsWith(com.exiwave.connect.messaging.BusinessMessaging.TOKEN_PREFIX);
        if (updates != null) {
            // "ALLOW UPDATES" / "STOP UPDATES": the customer decides whether the business's own software may message them
            out.add(ConversationEngine.textBody(businessMessaging.optIn(b, customer, "ALLOW".equals(updates))));
        } else if (apiButton) {
            // a tap on buttons the business's software sent: goes to its webhook; the customer gets a short receipt
            businessMessaging.event(b.getOrgId(), "button.pressed", b, customer,
                    Map.of("button", in.choice(), "messageId", in.token().substring(com.exiwave.connect.messaging.BusinessMessaging.TOKEN_PREFIX.length())));
            out.add(ConversationEngine.textBody("Thanks — " + b.getDisplayName() + " got your answer."));
        } else if (endAnswer && OwnerChats.END_NO.equals(in.choice())) {
            out.addAll(ownerChats.customerContinues(b, customer, now));
        } else if (endAnswer || (in != null && OwnerChats.isEndCommand(in.text()))) {
            // the customer ends the chat — always allowed, always polite
            out.addAll(ownerChats.customerEnds(b, customer, now));
        } else if (OwnerChats.isAsk(body)) {
            // "Ask about this" from the Shop: straight to the business team, with the product attached
            if (!trust.canAnswer(b) && !teamChat) out.add(ConversationEngine.textBody(b.getDisplayName() + " isn't taking questions in ExiWave right now. Please try again later."));
            else out.addAll(ownerChats.ask(agent, customer, body, now));
        } else if (photoReply != null) {
            out.addAll(photoReply);
        } else if (media || (in == null && body.get("transferId") != null)) {
            Conversation handoff = conversations.findOpen(b.getId(), customer).filter(c -> c.getStatus() == ConversationStatus.HANDOFF).orElse(null);
            if (handoff != null) keep(handoff, "IN", null, "[" + Objects.toString(body.get("fileName"), "attachment") + " — open the chat in the app to see attachments]", now);
            else out.add(ConversationEngine.textBody("I can only read text messages in this chat. Please type your message, or send Hi to see the menu."));
        } else if (in != null) {
            // Alerts first: LINK <code>, STOP ALERTS and "Was this you?" answers never reach a workflow.
            String alertReply = alerts.handleChat(agent.account(), customer, in.text(), in.choice());
            if (alertReply != null) out.add(ConversationEngine.textBody(alertReply));
            // No automated answers without an active category tick and a paid plan; people already handling a chat keep it.
            else if (!trust.canAnswer(b) && conversations.findOpen(b.getId(), customer).filter(c -> c.getStatus() == ConversationStatus.HANDOFF).isEmpty()) {
                metrics.counter("exiwave.connect.chat.unavailable").increment();
                out.add(ConversationEngine.textBody(b.getDisplayName() + "'s automated assistant isn't available right now. Please try again later."));
            }
            else out.addAll(route(agent, org, customer, in, now));
        }
        if (in != null && in.text() != null && updates == null && !apiButton)
            businessMessaging.event(b.getOrgId(), "message.received", b, customer, Map.of("text", in.text()));
        messenger.send(agent, customer, out);
        recordReply(b.getId(), QUEUED_AT.get(), out);
    }

    private static final ThreadLocal<Instant> QUEUED_AT = new ThreadLocal<>();

    /** bselect = a tap on a menu, button or product the business sent; anything else with text is typed text. */
    static ConversationEngine.Inbound inbound(Map<String, Object> body) {
        if ("bselect".equals(body.get("kind")) && body.get("bselect") instanceof Map<?, ?> sel && sel.get("id") != null) {
            String id = String.valueOf(sel.get("id"));
            if (id.length() > 64) return null;
            return ConversationEngine.Inbound.choice(id, sel.get("token") == null ? null : String.valueOf(sel.get("token")));
        }
        Object t = body.get("text");
        if (t == null || String.valueOf(t).isBlank() || body.get("transferId") != null) return null;
        String text = String.valueOf(t).trim();
        return ConversationEngine.Inbound.text(text.length() > MAX_INBOUND_TEXT ? text.substring(0, MAX_INBOUND_TEXT) : text);
    }

    static String disclosure(BusinessAccount b) {
        String n = b.getDisplayName();
        return "You're chatting with the automated assistant of " + n + ", run by ExiWave Connect for the business. ExiWave processes the messages "
                + "you send here so the assistant can answer, and if you ask for a person, the " + n + " team can read this chat. Send \"menu\" any time to see the options.";
    }

    // ------------------------------------------------------------------ routing

    private List<Map<String, Object>> route(BusinessMessenger.Agent agent, Organization org, UUID customer, ConversationEngine.Inbound in, Instant now) {
        BusinessAccount b = agent.account();
        Conversation conv = conversations.findOpen(b.getId(), customer).orElse(null);
        WorkflowExecution ex = conv == null || conv.getExecutionId() == null ? null : executions.findById(conv.getExecutionId()).orElse(null);
        if (conv != null && conv.getCallingAt() != null) {
            // 23 Dec: this chat is waiting on an outside call. Another server is still making it → leave the message
            // queued; it was interrupted long ago (the server stopped) → close it politely and take this message fresh.
            if (conv.getCallingAt().isAfter(now.minus(CALL_STALE))) throw new ChatBusy();
            interrupted(conv, "INTERRUPTED_UNCERTAIN");
            conv = null;
            ex = null;
        }
        if (conv != null && conv.getExpiresAt().isBefore(now)) {
            expire(conv, ex, now);
            conv = null;
        } else if (conv != null && conv.getStatus() == ConversationStatus.ACTIVE && (ex == null || ex.getStatus().terminal())) {
            save(conv.close(ConversationStatus.CLOSED, "STOPPED", now));
            conv = null;
        }

        if (conv != null && conv.getStatus() == ConversationStatus.HANDOFF) {
            ConnectTask t = conv.getHandoffTaskId() == null ? null : tasks.findById(conv.getHandoffTaskId()).orElse(null);
            if (t != null && t.getStatus() == TaskStatus.RESOLVED) {
                save(conv.close(ConversationStatus.CLOSED, "RESOLVED", now));
                conv = null;
            } else {
                keep(conv, "IN", null, in.text() != null ? in.text() : "[tapped: " + in.choice() + "]", now);
                conv.setLastInboundAt(now).setExpiresAt(now.plus(HANDOFF_EXPIRY)).setEndAskedAt(null);   // they wrote again: not done yet
                conversations.save(conv);
                handoffAlerts.customerWrote(conv);
                // A person is handling it. A tap on Main menu (or "menu") would otherwise look like it did nothing.
                boolean wantsMenu = ConversationEngine.MAIN_MENU.equals(in.choice()) || (in.text() != null && TriggerMatcher.isMenuCommand(in.text()));
                if (wantsMenu) return List.of(ConversationEngine.textBody("You're chatting with the " + b.getDisplayName()
                        + " team right now, so the menu is paused. They'll reply here. Send \"end chat\" to finish this chat and see the menu again."));
                return List.of();
            }
        }

        // 11 Dec (BusinessTrustIT on CI): a query hands back the workflow objects already loaded in this transaction
        // without re-reading them, so a plan that ended a moment ago still looked live. Re-read before deciding.
        List<Workflow> published = workflows.findByBusinessAccountIdAndStatusOrderByCreatedAtAsc(b.getId(), WorkflowStatus.PUBLISHED)
                .stream().map(this::fresh).filter(trust::workflowLive).toList();   // a workflow whose month ended (past grace) stops answering
        Context c = new Context(agent, org, customer, published, now);

        if (conv != null) { // a chat is waiting for this customer
            if (in.text() != null && TriggerMatcher.isMenuCommand(in.text())) {
                finish(conv, ex, ConversationStatus.ENDED, "MENU", ExecutionStatus.SUCCEEDED, null, null, now);
                return entry(c, in);
            }
            Pinned p = pinned(conv.getVersionId());
            ConversationEngine.State st = state(conv);
            if (p == null || st == null) {
                finish(conv, ex, ConversationStatus.FAILED, "STATE_LOST", ExecutionStatus.FAILED, "CHAT_STATE_LOST", "The chat could not be continued.", now);
                return List.of(ConversationEngine.textBody("Sorry, I lost track of our conversation. Send Hi to start again."));
            }
            Workflow w = workflows.findById(conv.getWorkflowId()).map(this::fresh).orElse(null);
            // ...and a chat already under way stops too when its workflow's month has ended (past grace).
            if (w != null && !trust.workflowLive(w)) {
                finish(conv, ex, ConversationStatus.ENDED, "WORKFLOW_LAPSED", ExecutionStatus.SUCCEEDED, null, null, now);
                return entry(c, in);
            }
            LiveEffects fx = new LiveEffects(ex, w == null ? "" : w.getName(), b, customer);
            ConversationEngine eng = new ConversationEngine(p.def(), fx, customerOf(customer), businessOf(b)).turnBudget(props.engine().chatTurnBudget());
            ConversationEngine.Turn turn = eng.resume(st, in);
            fx.failure = eng.failure();
            if (turn.state() != null && turn.state().status() == ConversationEngine.Status.RESTART) {
                finish(conv, ex, ConversationStatus.ENDED, "MENU", ExecutionStatus.SUCCEEDED, null, null, now);
                return entry(c, in);
            }
            conv.setLastInboundAt(now);
            apply(conv, ex, p.def(), turn, fx, now);
            return turn.replies();
        }

        if (in.choice() != null) {
            if (ConversationEngine.MAIN_MENU.equals(in.choice())) return entry(c, in);
            for (Workflow w : c.ofType(NodeType.TRIGGER_MENU_SELECTION)) {
                Map<String, Object> item = catalog.publishedItem(org.getId(), in.choice());
                if (item != null) return start(c, w, mapOf("item", item));
            }
            return expired(c);
        }
        String text = in.text();
        if (TriggerMatcher.isMenuCommand(text) && c.entry() != null) return entry(c, in);
        for (Workflow w : c.ofType(NodeType.TRIGGER_KEYWORD)) {
            Map<String, Object> cfg = c.trigger(w).cfg();
            String k = TriggerMatcher.keyword(text, strings(cfg.get("keywords")), cfg.get("match") == null ? null : String.valueOf(cfg.get("match")));
            if (k != null) return start(c, w, mapOf("text", text, "keyword", k));
        }
        for (Workflow w : c.ofType(NodeType.TRIGGER_GREETING)) {
            if (TriggerMatcher.isGreeting(text, strings(c.trigger(w).cfg().get("greetings")))) return start(c, w, mapOf("text", text));
        }
        for (Workflow w : c.ofType(NodeType.TRIGGER_MESSAGE)) return start(c, w, mapOf("text", text));
        return fallback(c);
    }

    private List<Map<String, Object>> entry(Context c, ConversationEngine.Inbound in) {
        Workflow w = c.entry();
        if (w == null) return fallback(c);
        return start(c, w, mapOf("text", in.text() == null ? "menu" : in.text()));
    }

    private List<Map<String, Object>> expired(Context c) {
        if (c.entry() == null) return List.of(ConversationEngine.textBody("That option has expired."));
        return List.of(menuButton("That option has expired. Tap Main menu to see the current options."));
    }

    private List<Map<String, Object>> fallback(Context c) {
        metrics.counter("exiwave.connect.chat.unrouted").increment();
        if (c.entry() == null) return List.of(ConversationEngine.textBody(c.agent().account().getDisplayName() + " can't answer chats here yet. Please try again later."));
        return List.of(menuButton("Sorry, I didn't understand that. Tap Main menu to see what I can help with."));
    }

    private static Map<String, Object> menuButton(String text) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("kind", "bbuttons");
        b.put("text", text);
        b.put("bbuttons", Map.of("text", text, "buttons", List.of(Map.of("id", ConversationEngine.MAIN_MENU, "label", "Main menu")), "token", newToken()));
        return b;
    }

    /** Starts {@code w}'s live version for this customer. */
    private List<Map<String, Object>> start(Context c, Workflow w, Map<String, Object> triggerInput) {
        Pinned p = w.getCurrentVersionId() == null ? null : pinned(w.getCurrentVersionId());
        if (p == null) return fallback(c);
        BusinessAccount b = c.agent().account();
        Instant now = c.now();
        Map<String, Object> input = new LinkedHashMap<>(triggerInput);
        input.put("customer", customerOf(c.customer()));
        // Run history records how the chat started, never what the customer wrote.
        Map<String, Object> recorded = new LinkedHashMap<>();
        recorded.put("customerUserId", c.customer().toString());
        recorded.put("businessAccountId", b.getId().toString());
        if (triggerInput.get("keyword") != null) recorded.put("keyword", triggerInput.get("keyword"));
        if (triggerInput.get("item") instanceof Map<?, ?> item) recorded.put("itemId", item.get("id"));
        WorkflowExecution ex = executions.save(WorkflowExecution.create().setOrgId(w.getOrgId()).setWorkflowId(w.getId()).setVersionId(p.versionId())
                .setVersionNo(p.versionNo()).setTriggerType(p.def().trigger().type()).setStatus(ExecutionStatus.RUNNING).setTestRun(false)
                .setInput(Json.write(recorded)).setTriggeredBy(c.customer()).setCreatedAt(now).setStartedAt(now));
        LiveEffects fx = new LiveEffects(ex, w.getName(), b, c.customer());
        ConversationEngine eng = new ConversationEngine(p.def(), fx, customerOf(c.customer()), businessOf(b)).turnBudget(props.engine().chatTurnBudget());
        ConversationEngine.Turn turn = eng.start(input);
        fx.failure = eng.failure();
        Conversation conv = Conversation.create().setOrgId(w.getOrgId()).setBusinessAccountId(b.getId()).setCustomerUserId(c.customer())
                .setWorkflowId(w.getId()).setVersionId(p.versionId()).setVersionNo(p.versionNo()).setExecutionId(ex.getId())
                .setStatus(ConversationStatus.ACTIVE).setStartedAt(now).setLastInboundAt(now).setExpiresAt(now.plus(IDLE_EXPIRY));
        metrics.counter("exiwave.connect.chat.started", "trigger", p.def().trigger().type()).increment();
        apply(conv, ex, p.def(), turn, fx, now);
        return turn.replies();
    }

    /** Persists a turn: conversation state, run history (names and branches only) and the execution's status. */
    private void apply(Conversation conv, WorkflowExecution ex, WorkflowDefinition def, ConversationEngine.Turn turn, LiveEffects fx, Instant now) {
        int seq = (int) nodeRuns.countByExecutionId(ex.getId());
        for (ConversationEngine.Trace t : turn.trace()) {
            Node n = def.node(t.nodeId());
            boolean failed = "error".equals(t.port()) && "failed".equals(t.note());
            String port = t.port() != null ? t.port() : t.note() != null && t.note().startsWith("waiting") ? "waiting" : null;
            long ms = Math.max(0, t.ms());
            String error = null;
            if (failed) {
                Object msg = t.output() instanceof Map<?, ?> m ? m.get("message") : null;
                error = (t.code() == null ? "" : t.code() + ": ") + (msg == null ? "The step failed." : msg);
            }
            Integer attempts = fx.attempts.get(t.nodeId());
            nodeRuns.save(NodeExecution.create().setExecutionId(ex.getId()).setNodeId(t.nodeId()).setNodeType(t.type())
                    .setLabel(n == null ? null : cut(n.label(), 120)).setStatus(failed ? NodeRunStatus.FAILED : NodeRunStatus.SUCCEEDED)
                    .setAttempts(attempts == null ? 1 : attempts)
                    .setPort(cut(port, 16)).setError(cut(error, 500)).setOutput(t.ms() >= 0 && t.output() != null ? stepSummary(t.output()) : null)
                    .setStartedAt(now).setFinishedAt(now.plusMillis(ms)).setDurationMs(ms).setSeq(seq++));
        }
        ConversationEngine.State st = turn.state();
        if (!turn.replies().isEmpty()) conv.setLastOutboundAt(now);
        conv.setTurns(st == null ? conv.getTurns() : st.turns());
        ex.setNodeCount(seq);
        switch (st == null ? ConversationEngine.Status.FAILED : st.status()) {
            case WAITING -> {
                conv.setStatus(ConversationStatus.ACTIVE).setWaitingNode(st.waitingNode()).setStateEnc(cipher.encrypt(Json.write(st))).setExpiresAt(now.plus(IDLE_EXPIRY));
                ex.setStatus(ExecutionStatus.WAITING_INPUT);
                save(conv);
                executions.save(ex);
            }
            case HANDOFF -> {
                conv.setStatus(ConversationStatus.HANDOFF).setWaitingNode(null).setStateEnc(null).setHandoffTaskId(fx.handoffTask).setExpiresAt(now.plus(HANDOFF_EXPIRY))
                        .setHandoffAt(now).setHandoffRemindedAt(null);
                save(conv);
                businesses.findById(conv.getBusinessAccountId()).ifPresent(biz -> handoffAlerts.handedOver(biz, conv));
                done(ex, ExecutionStatus.SUCCEEDED, fx.handoffTask == null ? null : Map.of("handoffTaskId", fx.handoffTask.toString()), null, null, now);
                metrics.counter("exiwave.connect.chat.handoff").increment();
            }
            case CALLING -> {
                // paused before an outside call: saved now (short transaction), the call runs after commit (drain)
                Instant callingAt = now.truncatedTo(java.time.temporal.ChronoUnit.MICROS);   // as the database stores it (compared in continueCall)
                conv.setStatus(ConversationStatus.ACTIVE).setWaitingNode(st.waitingNode()).setStateEnc(cipher.encrypt(Json.write(st))).setCallingAt(callingAt).setExpiresAt(now.plus(IDLE_EXPIRY));
                ex.setStatus(ExecutionStatus.RUNNING);
                save(conv);
                executions.save(ex);
                ConversationEngine eng = new ConversationEngine(def, fx, Map.of(), Map.of());
                Map<String, Object> ctx = eng.contextOf(st);
                // the engine's placeholders context, with the real customer and business
                ctx.put("customer", customerOf(conv.getCustomerUserId()));
                businesses.findById(conv.getBusinessAccountId()).ifPresent(biz -> ctx.put("business", businessOf(biz)));
                PENDING.set(new PendingCall(conv.getBusinessAccountId(), conv.getId(), conv.getVersionId(), st.waitingNode(), callingAt, ex, fx.workflowName,
                        ctx, st.vars() == null ? Map.of() : st.vars(), fx.queuedAt != null ? fx.queuedAt : QUEUED_AT.get()));
            }
            case ENDED, RESTART -> finish(conv, ex, ConversationStatus.ENDED, "COMPLETED", ExecutionStatus.SUCCEEDED, null, null, now);
            case FAILED -> {
                ConversationEngine.Failure f = fx.failure;
                String code = f == null ? "CHAT_STEP_FAILED" : cut(f.code(), 64);
                String msg = f == null ? "A step of the chat failed; the customer was told to try again later."
                        : f.message() + " The customer was told to try again later.";
                metrics.counter("exiwave.connect.chat.turn_failed", "code", code).increment();
                finish(conv, ex, ConversationStatus.FAILED, "ERROR", ExecutionStatus.FAILED, code, msg, now);
            }
        }
    }

    private void save(Conversation conv) {
        try {
            conversations.saveAndFlush(conv); // flush now: Hibernate would otherwise insert a new open chat before closing this one
        } catch (DataIntegrityViolationException e) {
            // ux_conversation_open: cannot happen while the business lock is held; fail loudly if it does
            throw new IllegalStateException("a second open conversation for the same customer", e);
        }
    }

    private void finish(Conversation conv, WorkflowExecution ex, ConversationStatus to, String reason, ExecutionStatus status, String code, String message, Instant now) {
        conv.close(to, reason, now);
        save(conv);
        if (ex != null) done(ex, status, null, code, message, now);
    }

    private void done(WorkflowExecution ex, ExecutionStatus status, Object output, String code, String message, Instant now) {
        if (ex.getStatus().terminal()) return;
        ex.setStatus(status).setFinishedAt(now).setErrorCode(code).setErrorMessage(message).setOutput(output == null ? null : Json.write(output));
        if (ex.getStartedAt() != null) ex.setDurationMs(Duration.between(ex.getStartedAt(), now).toMillis());
        executions.save(ex);
        metrics.counter("exiwave.connect.execution.finished", "status", status.name()).increment();
    }

    private void expire(Conversation conv, WorkflowExecution ex, Instant now) {
        boolean waiting = conv.getStatus() == ConversationStatus.ACTIVE;
        conv.close(ConversationStatus.EXPIRED, waiting ? "NO_REPLY" : "HANDOFF_IDLE", now);
        save(conv);
        if (ex != null && waiting) done(ex, ExecutionStatus.TIMED_OUT, null, "CUSTOMER_IDLE", "The customer did not reply within " + IDLE_EXPIRY.toHours() + " hours.", now);
    }

    // ------------------------------------------------------------------ housekeeping

    /** Expires idle chats and purges the stored messages of chats that closed long ago. */
    @Scheduled(fixedDelayString = "PT60S", initialDelayString = "PT40S")
    public void housekeeping() {
        if (!props.engine().enabled()) return;
        try {
            Instant now = clock.instant();
            for (UUID id : conversations.findExpired(now, PageRequest.of(0, 200))) {
                tx.executeWithoutResult(s -> conversations.findById(id).ifPresent(c -> {
                    if (!lock(c.getBusinessAccountId()) || !c.getStatus().open() || !c.getExpiresAt().isBefore(now)) return;
                    expire(c, c.getExecutionId() == null ? null : executions.findById(c.getExecutionId()).orElse(null), now);
                }));
            }
            // asked "shall we close this chat?" a day ago and no answer: close it with a thank-you
            for (UUID id : conversations.findEndAskedBefore(now.minus(OwnerChats.END_ANSWER_WAIT), PageRequest.of(0, 100))) {
                tx.executeWithoutResult(s -> conversations.findById(id).ifPresent(c -> {
                    if (!lock(c.getBusinessAccountId()) || c.getStatus() != ConversationStatus.HANDOFF || c.getEndAskedAt() == null) return;
                    BusinessAccount b = businesses.findById(c.getBusinessAccountId()).orElse(null);
                    if (b == null) return;
                    Map<String, Object> bye = ownerChats.closeUnanswered(b, c, now);
                    try { messenger.send(messenger.agent(b), c.getCustomerUserId(), List.of(bye)); } catch (RuntimeException e) { log.info("closing message not sent: {}", e.getClass().getSimpleName()); }
                }));
            }
            // 23 Dec: a chat whose outside call never finished (the server stopped mid-call): close it with an apology
            for (UUID id : jdbc.queryForList("select id from connect_conversation where calling_at < :t limit 100", Map.of("t", Timestamp.from(now.minus(CALL_STALE))), UUID.class)) {
                tx.executeWithoutResult(s -> conversations.findById(id).ifPresent(c -> {
                    if (!lock(c.getBusinessAccountId()) || c.getCallingAt() == null || !c.getCallingAt().isBefore(now.minus(CALL_STALE))) return;
                    interrupted(c, "INTERRUPTED_UNCERTAIN");
                }));
            }
            Integer purged = tx.execute(s -> messages.purgeClosedBefore(now.minus(HANDOFF_RETENTION)));
            tx.execute(s -> chatPhotos.purgeClosedBefore(now.minus(HANDOFF_RETENTION)));
            if (purged != null && purged > 0) metrics.counter("exiwave.connect.chat.messages_purged").increment(purged);
        } catch (RuntimeException e) {
            log.warn("chat housekeeping failed: {}", e.toString());
        }
    }

    // ------------------------------------------------------------------ helpers

    /** Records the customer (reply window) and returns true the first time they write to this business. */
    private boolean firstContact(UUID businessId, UUID customer, Instant now) {
        Map<String, Object> p = Map.of("b", businessId, "c", customer, "now", Timestamp.from(now));
        Timestamp disclosed = jdbc.query("insert into business_customer (business_account_id, customer_user_id, first_inbound_at, last_inbound_at) values (:b, :c, :now, :now) "
                + "on conflict (business_account_id, customer_user_id) do update set last_inbound_at = excluded.last_inbound_at returning disclosed_at", p,
                rs -> rs.next() ? rs.getTimestamp(1) : null);
        if (disclosed != null) return false;
        jdbc.update("update business_customer set disclosed_at = :now where business_account_id = :b and customer_user_id = :c", p);
        return true;
    }

    private void keep(Conversation conv, String direction, UUID author, String text, Instant now) {
        messages.save(new ConversationMessage(conv.getId(), direction, author, cipher.encrypt(Json.write(Map.of("text", text))), now));
    }

    private ConversationEngine.State state(Conversation conv) {
        try {
            return conv.getStateEnc() == null ? null : Json.read(cipher.decrypt(conv.getStateEnc()), ConversationEngine.State.class);
        } catch (RuntimeException e) {
            log.warn("conversation {} state unreadable: {}", conv.getId(), e.getClass().getSimpleName());
            return null;
        }
    }

    private record Pinned(UUID versionId, int versionNo, WorkflowDefinition def) {}

    private Pinned pinned(UUID versionId) {
        WorkflowVersion v = versions.findById(versionId).orElse(null);
        if (v == null) return null;
        WorkflowDefinition def = definitions.get(versionId);
        if (def == null) { def = WorkflowService.definition(v.getDefinition()); definitions.put(versionId, def); }
        return def.trigger() == null ? null : new Pinned(v.getId(), v.getVersionNo(), def);
    }

    private final class Context {
        private final BusinessMessenger.Agent agent;
        private final Organization org;
        private final UUID customer;
        private final List<Workflow> published;
        private final Instant now;
        private final Map<UUID, Node> triggers = new HashMap<>();

        Context(BusinessMessenger.Agent agent, Organization org, UUID customer, List<Workflow> published, Instant now) {
            this.agent = agent; this.org = org; this.customer = customer; this.published = published; this.now = now;
        }
        BusinessMessenger.Agent agent() { return agent; }
        UUID customer() { return customer; }
        Instant now() { return now; }

        Node trigger(Workflow w) {
            return triggers.computeIfAbsent(w.getId(), id -> {
                Pinned p = w.getCurrentVersionId() == null ? null : pinned(w.getCurrentVersionId());
                return p == null ? null : p.def().trigger();
            });
        }

        List<Workflow> ofType(NodeType type) {
            List<Workflow> out = new ArrayList<>();
            for (Workflow w : published) {
                Node t = trigger(w);
                if (t != null && type.name().equals(t.type()) && agent.account().getId().toString().equals(String.valueOf(t.cfg().get("businessAccountId")))) out.add(w);
            }
            return out;
        }

        /** The greeting workflow marked as the main menu, else the first greeting workflow. */
        Workflow entry() {
            List<Workflow> g = ofType(NodeType.TRIGGER_GREETING);
            for (Workflow w : g) if (ConversationEngine.bool(trigger(w).cfg().get("entry"))) return w;
            return g.isEmpty() ? null : g.get(0);
        }
    }

    /** Live side effects of one turn, attributed to the conversation's execution. */
    private final class LiveEffects implements ConversationEngine.Effects {
        private final WorkflowExecution ex;
        private final String workflowName;
        private final BusinessAccount business;
        private final UUID customer;
        UUID handoffTask;
        ConversationEngine.Failure failure;
        final Map<String, Integer> attempts = new HashMap<>();
        Instant queuedAt;

        LiveEffects(WorkflowExecution ex, String workflowName, BusinessAccount business, UUID customer) {
            this.ex = ex; this.workflowName = workflowName; this.business = business; this.customer = customer;
        }

        /**
         * Runs an action step. A step's own retry policy applies to transient failures (network, 5xx, timeouts), but the
         * customer is waiting: at most 3 attempts and 2 s of backoff in a chat, and never past the turn budget.
         */
        @Override public NodeResult run(Node node, NodeType type, Map<String, Object> ctx, Map<String, Object> vars) {
            return runWithRetry(node, type, ex, workflowName, ctx, vars, attempts);
        }
        /** 23 Dec (workflow audit F2): outside calls run after the turn's transaction (see callAndContinue). */
        @Override public boolean defer(Node node, NodeType type) { return type.remote(); }
        @Override public List<Map<String, Object>> catalog(String category, String type, int limit) { return catalog.published(business.getOrgId(), category, type, limit); }
        @Override public Map<String, Object> catalogItem(String id) { return catalog.publishedItem(business.getOrgId(), id); }
        @Override public Map<String, Object> handoff(Node node, String title, String priority, Map<String, Object> ctx) {
            ConnectTask t = tasks.findByExecutionIdAndNodeId(ex.getId(), node.id()).orElse(null);
            if (t == null) {
                Instant now = clock.instant();
                String who = users.findById(customer).map(u -> u.getDisplayName()).filter(s -> s != null && !s.isBlank()).orElse("A customer");
                t = tasks.save(ConnectTask.create().setOrgId(business.getOrgId()).setKind(TaskKind.SUPPORT_TICKET).setTitle(cut(title, 200))
                        .setDetails(cut(who + " asked for a person in the " + business.getDisplayName() + " chat (" + workflowName + "). Reply to them from Conversations; resolving this task hands the chat back to the assistant.", 2000))
                        .setPriority(List.of("LOW", "NORMAL", "HIGH").contains(priority) ? priority : "NORMAL").setStatus(TaskStatus.OPEN)
                        .setExecutionId(ex.getId()).setNodeId(node.id()).setCreatedAt(now).setUpdatedAt(now));
            }
            handoffTask = t.getId();
            return Map.of("taskId", t.getId().toString());
        }
        @Override public String token() { return newToken(); }
        @Override public String link(String url) {
            List<String> domains = orgs.findById(business.getOrgId()).map(Organization::getAllowedLinkDomains).orElse(List.of());
            return com.exiwave.connect.support.LinkPolicy.allowedOrNull(url, domains);
        }
    }

    /**
     * Runs an action step. A step's own retry policy applies to transient failures (network, 5xx, timeouts), but the
     * customer is waiting: at most 3 attempts and 2 s of backoff in a chat.
     */
    private NodeResult runWithRetry(Node node, NodeType type, WorkflowExecution ex, String workflowName, Map<String, Object> ctx, Map<String, Object> vars, Map<String, Integer> attempts) {
        int max = node.retry() == null ? 1 : Math.max(1, Math.min(node.retry().maxAttempts(), 3));
        long backoff = node.retry() == null ? 0 : Math.max(0, Math.min(node.retry().backoffMs(), 2000));
        NodeFailure last = null;
        for (int attempt = 1; attempt <= max; attempt++) {
            attempts.put(node.id(), attempt);
            try {
                return handlers.execute(node, type, ExecutionContext.conversation(ex, workflowName, ctx, vars, clock.instant().plus(props.engine().maxExecutionTime())));
            } catch (NodeFailure f) {
                last = f;
                if (!f.retryable() || attempt == max) throw f;
                try { Thread.sleep(Math.min(backoff * (1L << (attempt - 1)), 2000)); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); throw f; }
            }
        }
        throw last;
    }

    /** What a step produced, for the run history: key names and sizes only (chat answers stay out of the history). */
    static String stepSummary(Object output) {
        if (!(output instanceof Map<?, ?> m)) return null;
        Map<String, Object> s = new LinkedHashMap<>();
        for (Map.Entry<?, ?> e : m.entrySet()) {
            Object v = e.getValue();
            String k = String.valueOf(e.getKey());
            if (k.equals("code") || k.equals("status") || k.equals("found") || k.equals("statusCode") || v instanceof Boolean) s.put(k, v);
            else if (v instanceof List<?> l) s.put(k, "list of " + l.size());
            else if (v instanceof Map<?, ?> mm) s.put(k, "object with " + mm.size() + " fields");
            else s.put(k, v == null ? null : "value");
            if (s.size() >= 20) break;
        }
        return Json.write(s);
    }

    private Map<String, Object> customerOf(UUID id) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("userId", id.toString());
        m.put("name", users.findById(id).map(u -> u.getDisplayName()).filter(s -> s != null && !s.isBlank()).orElse("there"));
        return m;
    }

    private static Map<String, Object> businessOf(BusinessAccount b) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", b.getDisplayName());
        m.put("handle", b.getHandle());
        return m;
    }

    private static String newToken() { byte[] b = new byte[9]; RANDOM.nextBytes(b); return "t_" + HexFormat.of().formatHex(b); }

    private static Map<String, Object> mapOf(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put(String.valueOf(kv[i]), kv[i + 1]);
        return m;
    }

    static List<String> strings(Object o) {
        List<String> out = new ArrayList<>();
        if (o instanceof List<?> l) {
            for (Object x : l) if (x != null) out.add(String.valueOf(x));
        } else if (o instanceof String s) {
            for (String p : s.split(",")) if (!p.isBlank()) out.add(p.trim());
        }
        return out;
    }

    private static String cut(String s, int max) { return s == null ? null : s.length() <= max ? s : s.substring(0, max); }
}
