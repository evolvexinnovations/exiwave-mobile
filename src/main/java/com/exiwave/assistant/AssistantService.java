package com.exiwave.assistant;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.lists.ListDtos;
import com.exiwave.lists.ReminderService;
import com.exiwave.lists.ShoppingList;
import com.exiwave.lists.ShoppingListService;
import com.exiwave.memory.ConversationHistoryService;
import com.exiwave.memory.MemoryService;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.exiwave.assistant.AssistantTools.Action;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.*;
import java.util.*;

/**
 * Exi orchestration. With an AI provider configured the model plans with tools (see {@link AssistantTools});
 * the service runs them server-side (max {@value AssistantTools#MAX_ROUNDS} rounds), feeds the results back
 * and returns the final message plus {@code actions[]} describing what really happened. Without a provider
 * (or when it is unreachable) the deterministic rule parser handles the approved command set. The assistant
 * has no privileges of its own: every action calls the same services a button would, with the same policy
 * checks. Consequential external actions (calls) always go through an explicit confirmation.
 */
@Service
public class AssistantService implements AccountDataEraser {
    private static final Logger log = LoggerFactory.getLogger(AssistantService.class);
    static final Duration CONFIRM_TTL = Duration.ofMinutes(2);
    static final String UNREACHABLE = "I couldn't reach my brain just now. Please try again in a moment.";

    private final IntentParser parser;
    private final AssistantAnswerer answerer;
    private final AssistantTools tools;
    private final ConversationHistoryService conversations;
    private final CapabilityRegistry capabilities;
    private final CommunicationAuthorizationService authz;
    private final CallService calls;
    private final ShoppingListService lists;
    private final ReminderService reminders;
    private final MemoryService memory;
    private final AssistantConfirmationRepository confirmations;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ObjectMapper mapper;
    private final ExiWaveProperties props;
    private final Clock clock;
    private final MeterRegistry metrics;

    public AssistantService(IntentParser parser, AssistantAnswerer answerer, AssistantTools tools, ConversationHistoryService conversations,
                            CapabilityRegistry capabilities, CommunicationAuthorizationService authz,
                            CallService calls, ShoppingListService lists, ReminderService reminders, MemoryService memory,
                            AssistantConfirmationRepository confirmations, RateLimiter rateLimiter, AuditService audit, ObjectMapper mapper,
                            ExiWaveProperties props, Clock clock, MeterRegistry metrics) {
        this.parser = parser;
        this.answerer = answerer;
        this.tools = tools;
        this.conversations = conversations;
        this.capabilities = capabilities;
        this.authz = authz;
        this.calls = calls;
        this.lists = lists;
        this.reminders = reminders;
        this.memory = memory;
        this.confirmations = confirmations;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.mapper = mapper;
        this.props = props;
        this.clock = clock;
        this.metrics = metrics;
    }

    /** One earlier @Exi turn the app sends back so Exi can follow the conversation (user's own Exi chat only). */
    public record Turn(@Size(max = 16) String role, @Size(max = 4000) String content) {}
    public record Request(@NotBlank @Size(max = 4000) String text, @Size(max = 64) String timezone,
                          @Size(max = 8) String language, @Size(max = 10) List<Turn> history,
                          /** Chat snapshot the phone built for this question (E2E: only the app can read chats). Never stored. */
                          @Size(max = 12_000) String chats,
                          /** 8 Dec (owner): "no upload option in exi assistant" - a photo attached to this question, base64, never stored. */
                          @Size(max = 8_000_000) String imageBase64,
                          /** e.g. "image/jpeg"; required and validated against an allowlist when {@code imageBase64} is set. */
                          @Size(max = 32) String imageMime,
                          /** 12 Dec: the app's id for this question + answer, so "Clear this prompt" can remove them from history. */
                          @Size(max = 64) String exchangeId) {
        /** Backwards-compatible constructor for callers/tests that only pass text + timezone. */
        public Request(String text, String timezone) { this(text, timezone, null, null, null, null, null, null); }
        public Request(String text, String timezone, String language, List<Turn> history) { this(text, timezone, language, history, null, null, null, null); }
        public Request(String text, String timezone, String language, List<Turn> history, String chats) { this(text, timezone, language, history, chats, null, null, null); }
        public Request(String text, String timezone, String language, List<Turn> history, String chats, String imageBase64, String imageMime) { this(text, timezone, language, history, chats, imageBase64, imageMime, null); }
        /** The exchange id as a UUID, or null when absent or malformed (it is only a label for clearing). */
        public java.util.UUID exchangeUuid() {
            if (exchangeId == null || exchangeId.isBlank()) return null;
            try { return java.util.UUID.fromString(exchangeId.trim()); } catch (IllegalArgumentException e) { return null; }
        }
        private static final java.util.Set<String> ALLOWED_IMAGE_MIME = java.util.Set.of("image/jpeg", "image/png", "image/webp");
        /** A {@code data:<mime>;base64,<data>} URL for {@link ExiPrompt}, or null when no (valid) image was attached. */
        String imageDataUrl() {
            if (imageBase64 == null || imageBase64.isBlank() || imageMime == null || !ALLOWED_IMAGE_MIME.contains(imageMime.toLowerCase())) return null;
            return "data:" + imageMime.toLowerCase() + ";base64," + imageBase64;
        }
    }
    public enum Status { DONE, NEEDS_CONFIRMATION, NEEDS_CLARIFICATION, NEEDS_CAPABILITY, UNSUPPORTED, FAILED }


    /** One spoken sentence → target language. Empty when the model is unavailable. The text is never logged or stored. */
    public Optional<String> translateText(String text, String toCode, String fromCode) {
        String to = AssistantTextService.LANG_NAMES.getOrDefault(toCode.toLowerCase(), toCode);
        String from = fromCode == null ? null : AssistantTextService.LANG_NAMES.getOrDefault(fromCode.toLowerCase(), fromCode);
        String prompt = "Translate the following spoken sentence" + (from == null ? "" : " from " + from) + " into " + to
                + ". Output ONLY the translation, no quotes, no explanation. Keep names and numbers as they are.\n\n" + text;
        return answerer.answer(new AssistantAnswerer.AnswerContext(prompt, null, List.of(), List.of()))
                .map(String::trim).filter(x -> !x.isEmpty());
    }
    /**
     * @param actions    what really happened server-side this turn, in order (empty for plain answers)
     * @param capability for NEEDS_CAPABILITY: which capability must be enabled first (see {@link CapabilityRegistry})
     */
    public record Result(Status status, String action, String message, Map<String, Object> data, UUID confirmationId, List<Action> actions, String capability) {
        public Result(Status status, String action, String message, Map<String, Object> data, UUID confirmationId) { this(status, action, message, data, confirmationId, List.of(), null); }
        static Result of(Status s, String action, String message, Map<String, Object> data) { return new Result(s, action, message, data, null); }
        Result withActions(List<Action> a) { return new Result(status, action, message, data, confirmationId, List.copyOf(a), capability); }
    }

    /** Settings → Exi: on/off and health. Model/provider details sit under {@code diagnostics} and must never be shown as Exi's identity. */
    public record StatusView(boolean enabled, Instant lastOkAt, Instant lastErrorAt, Map<String, String> diagnostics) {}

    public StatusView status() {
        AssistantAnswerer.Status s = answerer.status();
        Map<String, String> diag = new LinkedHashMap<>();
        if (s.model() != null) diag.put("model", s.model());
        if (s.lastError() != null) diag.put("lastError", s.lastError());
        return new StatusView(s.enabled(), s.lastOkAt(), s.lastErrorAt(), diag);
    }

    public List<CapabilityRegistry.Capability> capabilities(AuthenticatedUser me) { return capabilities.list(me.userId()); }

    /** Longest a question is held as "being answered" (the lock is released as soon as it is answered). */
    static final Duration SAME_QUESTION_WINDOW = Duration.ofSeconds(90);

    /** Case and spacing don't make a different question. A hash keeps the text itself out of Redis. */
    public static String sameKey(String text) {
        String norm = text == null ? "" : text.trim().replaceAll("\\s+", " ").toLowerCase(java.util.Locale.ROOT);
        try {
            byte[] h = java.security.MessageDigest.getInstance("SHA-256").digest(norm.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            return java.util.HexFormat.of().formatHex(h, 0, 12);
        } catch (java.security.NoSuchAlgorithmException e) { return Integer.toHexString(norm.hashCode()); }
    }

    static String duplicateMessage(String language) {
        String c = language == null ? "en" : language.toLowerCase(java.util.Locale.ROOT);
        if (c.startsWith("te")) return "ఈ ప్రశ్నకు ఇప్పటికే సమాధానం ఇస్తున్నాను - ఒక్క క్షణం.";
        if (c.startsWith("ta")) return "இந்தக் கேள்விக்கு ஏற்கனவே பதில் தயார் செய்கிறேன் - ஒரு நொடி.";
        if (c.startsWith("hi")) return "इस सवाल का जवाब पहले से तैयार कर रहा हूँ - एक पल रुकिए।";
        return "I'm already answering that one - just a moment.";
    }

    @Transactional
    public Result handle(AuthenticatedUser me, Request req) {
        rateLimiter.check("exi:" + me.userId(), 60, Duration.ofMinutes(1));
        rateLimiter.check("exi:day:" + me.userId(), props.assistant().dailyQuotaPerUser(), Duration.ofDays(1));
        // 28 Dec (owner's AI spec: "avoid duplicate API requests / prevent accidental repeated submissions"): while a
        // question is still being answered, the same question again (a double tap, a re-sent request, a script hitting
        // the API) isn't asked a second time - no second paid call and no second question off the daily 20. Once the
        // first is answered, asking again works as normal (e.g. "call Mom" again after adding Mom).
        String sameLock = "exi:same:" + me.userId() + ":" + sameKey(req.text());
        if (rateLimiter != null && !rateLimiter.tryAcquire(sameLock, 1, SAME_QUESTION_WINDOW)) {
            metrics.counter("exiwave.assistant.duplicate").increment();
            return Result.of(Status.UNSUPPORTED, "exi.duplicate", duplicateMessage(req.language()), Map.of("reason", "duplicate"));
        }
        try {
            if (bigBudget != null) bigBudget.open(me.userId(), req.text());
            return answerOnce(me, req);
        } finally {
            if (bigBudget != null) bigBudget.close();
            if (rateLimiter != null) rateLimiter.release(sameLock);
        }
    }

    private Result answerOnce(AuthenticatedUser me, Request req) {
        ZoneId zone = zone(req.timezone());
        // 6 Dec: who may use Exi and their own daily limit (beta places, owner grants) — see ExiAccess.
        boolean counted = false;
        // 30 Dec (owner): no Exi on ExiWave Web for anybody.
        if (isWebDevice(me)) return Result.of(Status.UNSUPPORTED, "exi.blocked", ExiAccess.blockedMessage(req.language()), Map.of("reason", "web"));
        if (access != null) {
            ExiAccess.Decision d = access.decide(me.userId(), true);
            if (!d.allowed()) {
                // blocked number, or beta access taken away by an admin → "not available"; not picked in the draw → the beta note
                boolean notPicked = "beta_not_picked".equals(d.reason());
                String msg = notPicked ? ExiAccess.notPickedMessage(req.language()) : ExiAccess.blockedMessage(req.language());
                return Result.of(Status.UNSUPPORTED, notPicked ? "exi.beta_not_picked" : "beta_removed".equals(d.reason()) ? "exi.beta_removed" : "exi.blocked", msg, Map.of("reason", d.reason()));
            }
            if (questions != null && d.dailyLimit() != null) {
                Optional<Result> over = questions.take(me.userId(), req.language(), d.dailyLimit());
                if (over.isPresent()) return over.get();
                counted = true;
            }
        } else if (questions != null && questions.limited()) {
            // Daily question allowance (2 Dec): over it, a polite answer with steps for another app — and not recorded.
            Optional<Result> over = questions.take(me.userId(), req.language());
            if (over.isPresent()) return over.get();
            counted = true;
        }
        Result result = route(me, req, zone);
        // Exi couldn't be reached: that question doesn't count.
        if (counted && UNREACHABLE.equals(result.message())) questions.giveBack(me.userId());
        if (result.status() != Status.NEEDS_CAPABILITY) {   // remembered only while Memory is on (ConversationHistoryService checks)
            conversations.record(me.userId(), "user", req.text(), req.exchangeUuid());
            conversations.record(me.userId(), "assistant", result.message(), req.exchangeUuid());
        }
        return result;
    }

    private com.exiwave.assistant.images.ExiImages images;
    /** Image creation (optional bean; setter so existing constructors and tests stay as they are). */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setImages(com.exiwave.assistant.images.ExiImages images) { this.images = images; }

    private BigModelBudget bigBudget;
    /** 29 Dec: per-person daily cap on the bigger model (optional bean, setter injection like images). */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setBigBudget(BigModelBudget bigBudget) { this.bigBudget = bigBudget; }

    private com.exiwave.assistant.images.ExiQuestions questions;
    /** Daily question allowance (optional bean, setter injection like images). */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setQuestions(com.exiwave.assistant.images.ExiQuestions questions) { this.questions = questions; }

    /** Today's allowances: pictures and questions. */
    /**
     * 30 Dec (owner: "Exi is showing for all users — it is only for the random 200 … only for that 200 we have to
     * display Exi, not for all; not in web"): {@code available} says whether the phone app shows Exi at all. It is false
     * on ExiWave Web and for anyone not picked in the beta draw (or blocked); asking for it makes the one-time draw,
     * so the app knows before the person ever opens Exi.
     */
    public record Allowances(com.exiwave.assistant.images.ExiImages.Quota images, com.exiwave.assistant.images.ExiQuestions.Allowance questions,
                             boolean available) {}
    public Allowances allowances(AuthenticatedUser me) {
        var none = new com.exiwave.assistant.images.ExiQuestions.Allowance(0, 0, 0);
        boolean web = isWebDevice(me);
        if (questions == null) return new Allowances(imageQuota(me), none, !web);
        if (access == null) return new Allowances(imageQuota(me), questions.allowance(me.userId()), !web);
        ExiAccess.Decision d = access.decide(me.userId(), !web);
        if (web || !d.allowed()) return new Allowances(imageQuota(me), new com.exiwave.assistant.images.ExiQuestions.Allowance(0, 0, 0), false);
        return new Allowances(imageQuota(me), d.dailyLimit() == null ? none : questions.allowance(me.userId(), d.dailyLimit()), true);
    }

    private com.exiwave.identity.DeviceRepository devices;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setDevices(com.exiwave.identity.DeviceRepository devices) { this.devices = devices; }

    /** 30 Dec: Exi is a phone feature — never on ExiWave Web. */
    boolean isWebDevice(AuthenticatedUser me) {
        if (devices == null || me == null || me.deviceId() == null) return false;
        return devices.findById(me.deviceId()).map(d -> d.getPlatform() == com.exiwave.identity.Platform.WEB).orElse(false);
    }

    private ExiAccess access;
    /** 6 Dec: beta places and owner grants (optional bean, setter injection like the allowances). */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setAccess(ExiAccess access) { this.access = access; }

    public com.exiwave.assistant.images.ExiImages.Quota imageQuota(AuthenticatedUser me) {
        return images == null ? new com.exiwave.assistant.images.ExiImages.Quota(false, 0, 0, 0, "total") : images.quota(me.userId());
    }

    private Result route(AuthenticatedUser me, Request req, ZoneId zone) {
        // "Draw a cat on the moon": straight to image creation — no model round needed to recognise it.
        if (images != null) {
            Optional<String> what = com.exiwave.assistant.images.ExiImages.imageRequest(req.text());
            if (what.isPresent()) return images.generate(me.userId(), what.get(), req.language());
        }
        Intent intent = parser.parse(req.text(), List.of());
        // A shopping add is handled by the rules when the items are unambiguous ("milk", "curd and milk").
        // Several words with no separator ("curd milk") go to the model, which can tell one item from two.
        boolean simpleAdd = intent.type() == Intent.Type.ADD_SHOPPING_ITEM && simpleItems(intent.slot("item"));
        boolean trivial = simpleAdd || intent.type() == Intent.Type.SEARCH_YOUTUBE || intent.type() == Intent.Type.SEARCH_SPOTIFY;
        if (answerer.enabled() && !trivial) {
            Optional<Result> planned = orchestrate(me, req, zone);
            if (planned.isPresent()) return planned.get();
            // Provider unreachable: the deterministic parser still covers the basic commands.
        }
        return rules(me, req, zone, intent);
    }

    // ------------------------------------------------------------------ tool orchestration

    private Optional<Result> orchestrate(AuthenticatedUser me, Request req, ZoneId zone) {
        List<AssistantAnswerer.Turn> history = req.history() != null && !req.history().isEmpty()
                ? req.history().stream().map(t -> new AssistantAnswerer.Turn(t.role(), t.content())).toList()
                : conversations.recent(me.userId(), 10).stream().map(t -> new AssistantAnswerer.Turn(t.role(), t.content())).toList();
        boolean memoryOn = memory.isEnabled(me.userId());
        List<Map<String, Object>> messages = ExiPrompt.messages(req.text(), req.language(), zone, clock.instant().atZone(zone), memoryOn,
                memoryOn ? memory.recall(me.userId(), 20) : List.of(), history, req.chats(), req.imageDataUrl());
        AssistantTools.Ctx ctx = new AssistantTools.Ctx(me, req, zone);
        List<Action> actions = new ArrayList<>();
        for (int round = 0; round < AssistantTools.MAX_ROUNDS; round++) {
            Optional<AssistantAnswerer.Reply> reply = answerer.complete(messages, AssistantTools.SPECS);
            if (reply.isEmpty()) {
                // Provider died. Before anything ran → let the caller fall back; after → report honestly what did happen.
                return actions.isEmpty() ? Optional.empty() : Optional.of(summarise(actions, UNREACHABLE));
            }
            metrics.counter("exiwave.assistant.round").increment();
            AssistantAnswerer.Reply r = reply.get();
            if (r.toolCalls().isEmpty()) {
                return Optional.of(r.content() == null || r.content().isBlank()
                        ? Result.of(Status.FAILED, "exi.tools", "Exi couldn't complete that. Please try again.", Map.of()).withActions(actions)
                        : Result.of(Status.DONE, actions.isEmpty() ? "chat.answer" : "exi.tools", r.content(), Map.of()).withActions(actions));
            }
            messages.add(assistantMessage(r));
            for (AssistantAnswerer.ToolCall call : r.toolCalls()) {
                metrics.counter("exiwave.assistant.tool", "tool", call.name()).increment();
                AssistantTools.Step step = tools.execute(ctx, call);
                if (step instanceof AssistantTools.Finish f) return Optional.of(f.result().withActions(actions));
                AssistantTools.Done d = (AssistantTools.Done) step;
                actions.add(d.action());
                if (!d.action().ok()) metrics.counter("exiwave.assistant.tool.failed", "tool", call.name()).increment();
                messages.add(Map.of("role", "tool", "tool_call_id", call.id(), "name", call.name(), "content", tools.json(d.toolResult())));
            }
        }
        // Round budget spent: one last turn without tools to phrase the outcome, else a deterministic summary.
        messages.add(Map.of("role", "user", "content", "Tool budget exhausted. Tell the user what was done and what was not, briefly."));
        String msg = answerer.complete(messages, List.of()).map(AssistantAnswerer.Reply::content).filter(c -> c != null && !c.isBlank()).orElse(null);
        return Optional.of(msg == null ? summarise(actions, null) : Result.of(Status.DONE, "exi.tools", msg, Map.of()).withActions(actions));
    }

    private Map<String, Object> assistantMessage(AssistantAnswerer.Reply r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("role", "assistant");
        m.put("content", r.content() == null ? "" : r.content());
        m.put("tool_calls", r.toolCalls().stream().map(c -> Map.of("id", c.id(), "type", "function",
                "function", Map.of("name", c.name(), "arguments", tools.json(c.arguments())))).toList());
        return m;
    }

    /** Deterministic outcome report built from the persisted actions only. */
    static Result summarise(List<Action> actions, String prefix) {
        StringBuilder sb = new StringBuilder(prefix == null ? "" : prefix + " Here's what did happen: ");
        List<String> done = actions.stream().filter(Action::ok).map(Action::summary).toList();
        List<String> failed = actions.stream().filter(a -> !a.ok()).map(a -> a.tool().replace('_', ' ') + " failed: " + a.error()).toList();
        if (!done.isEmpty()) sb.append(String.join("; ", done)).append('.');
        if (!failed.isEmpty()) sb.append(done.isEmpty() ? "" : " But ").append(String.join("; ", failed));
        boolean anyOk = !done.isEmpty();
        return Result.of(anyOk ? Status.DONE : Status.FAILED, "exi.tools", sb.toString().trim(), Map.of()).withActions(actions);
    }

    // ------------------------------------------------------------------ deterministic fallback

    private Result rules(AuthenticatedUser me, Request req, ZoneId zone, Intent intent) {
        metrics.counter("exiwave.assistant.intent", "type", intent.type().name(), "parser", parser.name()).increment();
        try {
            return switch (intent.type()) {
                case CALL_CONTACT -> planCall(me, intent);
                case ADD_SHOPPING_ITEM -> addItem(me, intent);
                case CREATE_REMINDER -> createReminder(me, intent, zone);
                case SEARCH_YOUTUBE -> tools.playMedia("youtube", intent.slot("query"));
                case SEARCH_SPOTIFY -> tools.playMedia("spotify", intent.slot("query"));
                case REMEMBER -> remember(me, intent, req);
                case UNSUPPORTED -> Result.of(Status.UNSUPPORTED, null, answerer.enabled()
                                // Provider configured but unreachable (key/model/quota/network) — say so instead of pretending.
                                ? UNREACHABLE
                                // No provider configured on this server at all.
                                : "My AI answers are switched off on this server. I can still call a contact, add items to your shopping list, set reminders, or search YouTube and Spotify.",
                                Map.of("aiEnabled", String.valueOf(answerer.enabled())));
            };
        } catch (ApiException e) {
            metrics.counter("exiwave.assistant.failed", "code", e.code().name()).increment();
            return Result.of(Status.FAILED, intent.type().name().toLowerCase(), e.getMessage(), Map.of("errorCode", e.code().name()));
        }
    }

    // ------------------------------------------------------------------ actions

    private Result planCall(AuthenticatedUser me, Intent intent) {
        String who = intent.slot("who");
        if (who == null || who.isBlank()) return Result.of(Status.NEEDS_CLARIFICATION, "call", "Who would you like to call?", Map.of());
        List<Map<String, Object>> candidates = tools.resolveContacts(me, who);
        if (candidates.isEmpty()) return Result.of(Status.NEEDS_CLARIFICATION, "call", "I couldn't find \"" + who + "\" in your contacts.", Map.of());
        if (candidates.size() > 1) return Result.of(Status.NEEDS_CLARIFICATION, "call", "Which " + who + " do you mean?", Map.of("candidates", candidates));
        UUID target = (UUID) candidates.get(0).get("userId");
        String media = "VIDEO".equals(intent.slot("media")) ? "VIDEO" : "AUDIO";
        if (!authz.authorize(me.userId(), target, Channel.CALL).authorized()) {
            return Result.of(Status.FAILED, "call", candidates.get(0).get("name") + " can't be called right now.", Map.of());
        }
        Instant now = clock.instant();
        AssistantConfirmation c = confirmations.save(new AssistantConfirmation(me.userId(), "CALL", json(Map.of("calleeId", target.toString(), "media", media)), now, now.plus(CONFIRM_TTL)));
        return new Result(Status.NEEDS_CONFIRMATION, "call", "Call " + candidates.get(0).get("name") + (media.equals("VIDEO") ? " on video?" : "?"),
                Map.of("calleeId", target, "name", candidates.get(0).get("name"), "media", media), c.getId());
    }

    @Transactional
    public Result confirm(AuthenticatedUser me, UUID confirmationId) {
        Instant now = clock.instant();
        AssistantConfirmation c = confirmations.findByIdAndUserId(confirmationId, me.userId()).orElseThrow(() -> ApiException.notFound("Confirmation"));
        if (!c.isUsable(now)) throw ApiException.invalidState("That confirmation has expired. Ask again.");
        c.consume(now);
        confirmations.save(c);
        Map<String, String> p = read(c.getPayload());
        if ("CALL".equals(c.getActionType())) {
            // Policy is re-evaluated inside CallService at execution time; nothing is grandfathered.
            CallDtos.CallView call = calls.initiate(me, new CallDtos.InitiateRequest(UUID.fromString(p.get("calleeId")), p.get("media")));
            audit.success(me.userId(), me.deviceId(), "ASSISTANT_CALL", "call", call.id().toString());
            if (call.state() == com.exiwave.calls.CallState.ENDED) return Result.of(Status.FAILED, "call", "They're busy right now.", Map.of("call", call));
            return Result.of(Status.DONE, "call", "Calling now.", Map.of("call", call));
        }
        throw ApiException.invalidState("Unknown action.");
    }

    static boolean simpleItems(String item) {
        if (item == null) return true;
        for (String part : AssistantTools.splitItems(item)) if (part.trim().split("\\s+").length > 1 && !part.matches(".*\\d.*")) return false;
        return true;
    }

    private Result addItem(AuthenticatedUser me, Intent intent) {
        String item = intent.slot("item");
        if (item == null || item.isBlank()) return Result.of(Status.NEEDS_CLARIFICATION, "shopping.add", "What should I add?", Map.of());
        ShoppingList list = lists.resolveForAssistant(me.userId(), intent.slot("list"));
        if (list == null) list = lists.resolveForAssistant(me.userId(), null);
        ListDtos.ListView created = null;
        if (list == null) {
            created = lists.create(me, new ListDtos.CreateList(intent.slot("list") == null ? "Shopping" : intent.slot("list")));
        }
        UUID listId = created != null ? created.id() : list.getId();
        String listName = created != null ? created.name() : list.getName();
        // "curd and milk" -> two items.
        List<String> added = new ArrayList<>();
        UUID lastId = null;
        for (String it : AssistantTools.splitItems(item)) {
            var saved = lists.addItemInternal(me.userId(), listId, new ListDtos.AddItem(null, it, null));
            added.add(saved.getText());
            lastId = saved.getId();
        }
        return Result.of(Status.DONE, "shopping.add", "Added " + AssistantTools.join(added) + " to " + listName + ".", Map.of("listId", listId, "itemId", lastId, "items", added));
    }

    private Result createReminder(AuthenticatedUser me, Intent intent, ZoneId zone) {
        String when = intent.slot("when");
        Optional<Instant> due = when == null ? Optional.empty() : TimeExpressionParser.parse(when, zone, clock.instant());
        if (due.isEmpty()) return Result.of(Status.NEEDS_CLARIFICATION, "reminder.create", "When should I remind you? For example \"at 6 pm\" or \"tomorrow at 9\".", Map.of());
        String label = intent.slot("task") == null || intent.slot("task").isBlank() ? "Reminder" : intent.slot("task");
        var r = reminders.createInternal(me.userId(), new ListDtos.CreateReminder(null, label, due.get(), zone.getId()));
        var view = ReminderService.view(r);
        return Result.of(Status.DONE, "reminder.create", "I'll remind you at " + due.get().atZone(zone).toLocalTime().withSecond(0).withNano(0) + " (" + zone.getId() + ").",
                Map.of("reminderId", r.getId(), "dueAt", r.getDueAt(), "timezone", zone.getId(), "label", r.getLabel()))
                .withActions(List.of(Action.ok("create_reminder", "Reminder \"" + view.label() + "\" set for " + view.at(), view)));
    }

    private Result remember(AuthenticatedUser me, Intent intent, Request req) {
        if (!memory.isEnabled(me.userId())) {
            return new Result(Status.NEEDS_CAPABILITY, "memory.save", "I can remember that once personal memory is on. Turn it on and ask me again.",
                    Map.of("request", AssistantTools.request(req)), null, List.of(), "memory");
        }
        var e = memory.add(me, intent.slot("fact"), "ASSISTANT", "exi:remember");
        return Result.of(Status.DONE, "memory.save", "Noted.", Map.of("entryId", e.id()));
    }

    // ------------------------------------------------------------------ helpers

    private static ZoneId zone(String tz) {
        try { return tz == null || tz.isBlank() ? ZoneOffset.UTC : ZoneId.of(tz); } catch (DateTimeException e) { throw ApiException.badRequest("Unknown timezone."); }
    }


    private String json(Map<String, String> m) {
        try { return mapper.writeValueAsString(m); } catch (Exception e) { throw new IllegalStateException(e); }
    }

    private Map<String, String> read(String json) {
        try { return mapper.readValue(json, new TypeReference<Map<String, String>>() {}); } catch (Exception e) { return Map.of(); }
    }

    @Transactional
    public int purgeExpired() {
        return confirmations.deleteExpired(clock.instant());
    }

    @Override
    public String domain() { return "assistant"; }

    @Override
    public void eraseUserData(UUID userId) {
        confirmations.deleteByUserId(userId);
        if (images != null) images.erase(userId);
        if (questions != null) questions.erase(userId);
        if (access != null) access.erase(userId);
    }
}
