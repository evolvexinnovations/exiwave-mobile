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
    public record Turn(@Size(max = 16) String role, @Size(max = 1000) String content) {}
    public record Request(@NotBlank @Size(max = 500) String text, @Size(max = 64) String timezone,
                          @Size(max = 8) String language, @Size(max = 10) List<Turn> history,
                          /** Chat snapshot the phone built for this question (E2E: only the app can read chats). Never stored. */
                          @Size(max = 12_000) String chats) {
        /** Backwards-compatible constructor for callers/tests that only pass text + timezone. */
        public Request(String text, String timezone) { this(text, timezone, null, null, null); }
        public Request(String text, String timezone, String language, List<Turn> history) { this(text, timezone, language, history, null); }
    }
    public enum Status { DONE, NEEDS_CONFIRMATION, NEEDS_CLARIFICATION, NEEDS_CAPABILITY, UNSUPPORTED, FAILED }

    /**
     * Translate one message the user tapped "Translate" on (the phone decrypts it and sends only that text).
     * {@code targetLang} is a BCP-47 tag; {@code to}/{@code from} are older aliases still accepted.
     */
    public record TranslateRequest(@NotBlank @Size(max = 4000) String text, @Size(max = 35) String targetLang,
                                   @Size(max = 35) String to, @Size(max = 35) String from) {
        String target() { return targetLang != null && !targetLang.isBlank() ? targetLang.trim() : to == null ? null : to.trim(); }
    }
    /** {@code sourceLang}: the detected language of the original (null when unknown). */
    public record TranslateResult(String text, String sourceLang) {}

    /** "Writing help": rewrite a draft the user typed, in one of a few styles. */
    public record RewriteRequest(@NotBlank @Size(max = 4000) String text,
                                 @jakarta.validation.constraints.NotNull @jakarta.validation.constraints.Pattern(regexp = "polish|friendly|formal|shorter|fix",
                                         message = "style must be polish, friendly, formal, shorter or fix") String style) {}
    public record RewriteResult(String text) {}

    static final String TRANSLATE_UNAVAILABLE = "Translation isn't available right now.";
    static final String REWRITE_UNAVAILABLE = "Writing help isn't available right now.";
    private static final java.util.regex.Pattern LANG_TAG = java.util.regex.Pattern.compile("[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}");

    private static final Map<String, String> LANG_NAMES = Map.of("en", "English", "te", "Telugu", "ta", "Tamil", "hi", "Hindi",
            "kn", "Kannada", "ml", "Malayalam", "mr", "Marathi", "bn", "Bengali", "gu", "Gujarati", "pa", "Punjabi");

    /** Language codes the translator is prompted for by name (others are passed through as given). */
    public static java.util.Set<String> translatableLanguages() { return LANG_NAMES.keySet(); }

    /** Message translation. The text is sent to the provider for this one request and never logged or stored. */
    public TranslateResult translate(AuthenticatedUser me, TranslateRequest req) {
        String target = req.target();
        if (target == null || !LANG_TAG.matcher(target).matches()) throw ApiException.badRequest("Choose a language to translate into.");
        if (!answerer.enabled()) throw ApiException.invalidState(TRANSLATE_UNAVAILABLE);
        rateLimiter.check("exi:msgtr:" + me.userId(), 60, Duration.ofHours(1));
        String to = LANG_NAMES.getOrDefault(target.toLowerCase(Locale.ROOT), target);
        String system = "You translate chat messages. Translate the user's message into " + to + " (language tag " + target + ")."
                + " Keep names, numbers, emoji, links and line breaks as they are, and keep the tone."
                + " Respond ONLY with a JSON object: {\"sourceLang\":\"<BCP-47 tag of the original language>\",\"text\":\"<the translation>\"}."
                + " If the message is already in " + to + ", return it unchanged.";
        String content = completeOnce(system, req.text()).orElseThrow(() -> ApiException.invalidState(TRANSLATE_UNAVAILABLE));
        metrics.counter("exiwave.assistant.translate").increment();
        return parseTranslation(content, mapper);
    }

    /** Writing help: polish / friendly / formal / shorter / fix spelling and grammar. Same privacy as translation. */
    public RewriteResult rewrite(AuthenticatedUser me, RewriteRequest req) {
        if (!answerer.enabled()) throw ApiException.invalidState(REWRITE_UNAVAILABLE);
        rateLimiter.check("exi:rewrite:" + me.userId(), 30, Duration.ofHours(1));
        String how = switch (req.style()) {
            case "friendly" -> "Make it warmer and more friendly";
            case "formal" -> "Make it more formal and professional";
            case "shorter" -> "Make it shorter and more concise, keeping the meaning";
            case "fix" -> "Fix only spelling, grammar and punctuation; change nothing else";
            default -> "Polish it so it reads clearly and naturally";
        };
        String system = "You help people write chat messages. " + how + ". Keep the same language as the message, the same meaning,"
                + " names, numbers, emoji and links. Respond with ONLY the rewritten message: no quotes, no explanation, no options.";
        String out = completeOnce(system, req.text()).map(AssistantService::stripQuotes).filter(s -> !s.isBlank())
                .orElseThrow(() -> ApiException.invalidState(REWRITE_UNAVAILABLE));
        metrics.counter("exiwave.assistant.rewrite", "style", req.style()).increment();
        return new RewriteResult(out);
    }

    /** One plain chat-completions round (no tools, no Exi persona). Empty when the provider is unavailable. */
    private Optional<String> completeOnce(String system, String text) {
        try {
            List<Map<String, Object>> messages = List.of(Map.of("role", "system", "content", system), Map.of("role", "user", "content", text));
            return answerer.complete(messages, List.of()).map(AssistantAnswerer.Reply::content).map(String::trim).filter(s -> !s.isEmpty());
        } catch (RuntimeException e) {
            log.warn("assistant text request failed: {}", e.getClass().getSimpleName());
            return Optional.empty();
        }
    }

    /** Tolerates code fences and plain-text answers (then the whole answer is the translation). Package-private for tests. */
    static TranslateResult parseTranslation(String content, ObjectMapper mapper) {
        String c = content.trim();
        if (c.startsWith("```")) c = c.replaceFirst("^```(?:json)?\\s*", "").replaceFirst("\\s*```$", "").trim();
        try {
            var node = mapper.readTree(c);
            if (node != null && node.isObject() && node.path("text").isTextual()) {
                String src = node.path("sourceLang").asText("").trim();
                return new TranslateResult(node.path("text").asText(), LANG_TAG.matcher(src).matches() ? src.toLowerCase(Locale.ROOT) : null);
            }
        } catch (Exception ignored) {
            // not JSON: fall through
        }
        return new TranslateResult(stripQuotes(c), null);
    }

    private static String stripQuotes(String s) {
        String t = s.trim();
        if (t.length() >= 2 && ((t.startsWith("\"") && t.endsWith("\"")) || (t.startsWith("“") && t.endsWith("”")))) t = t.substring(1, t.length() - 1).trim();
        return t;
    }

    /** One spoken sentence → target language. Empty when the model is unavailable. The text is never logged or stored. */
    public Optional<String> translateText(String text, String toCode, String fromCode) {
        String to = LANG_NAMES.getOrDefault(toCode.toLowerCase(), toCode);
        String from = fromCode == null ? null : LANG_NAMES.getOrDefault(fromCode.toLowerCase(), fromCode);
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

    @Transactional
    public Result handle(AuthenticatedUser me, Request req) {
        rateLimiter.check("exi:" + me.userId(), 60, Duration.ofMinutes(1));
        rateLimiter.check("exi:day:" + me.userId(), props.assistant().dailyQuotaPerUser(), Duration.ofDays(1));
        ZoneId zone = zone(req.timezone());
        Result result = route(me, req, zone);
        if (result.status() != Status.NEEDS_CAPABILITY) {   // remembered only while Memory is on (ConversationHistoryService checks)
            conversations.record(me.userId(), "user", req.text());
            conversations.record(me.userId(), "assistant", result.message());
        }
        return result;
    }

    private Result route(AuthenticatedUser me, Request req, ZoneId zone) {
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
                memoryOn ? memory.recall(me.userId(), 20) : List.of(), history, req.chats());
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
    public void eraseUserData(UUID userId) { confirmations.deleteByUserId(userId); }
}
