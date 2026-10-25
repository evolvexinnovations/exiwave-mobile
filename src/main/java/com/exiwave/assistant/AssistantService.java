package com.exiwave.assistant;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.Contact;
import com.exiwave.contacts.ContactRepository;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos;
import com.exiwave.lists.ListDtos;
import com.exiwave.lists.ReminderService;
import com.exiwave.lists.ShoppingList;
import com.exiwave.lists.ShoppingListService;
import com.exiwave.memory.MemoryService;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;

/**
 * @exi orchestration: intent recognition → authorization → planning → confirmation (for actions with
 * external consequences) → execution through the ordinary application services → result reporting.
 * The assistant has no privileges of its own: every action calls the same services a button would,
 * with the same policy checks. No conversation history is stored server-side.
 */
@Service
public class AssistantService implements AccountDataEraser {
    private static final Duration CONFIRM_TTL = Duration.ofMinutes(2);

    private final IntentParser parser;
    private final AssistantAnswerer answerer;
    private final ContactRepository contacts;
    private final UserService users;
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

    public AssistantService(IntentParser parser, AssistantAnswerer answerer, ContactRepository contacts, UserService users, CommunicationAuthorizationService authz,
                            CallService calls, ShoppingListService lists, ReminderService reminders, MemoryService memory,
                            AssistantConfirmationRepository confirmations, RateLimiter rateLimiter, AuditService audit, ObjectMapper mapper,
                            ExiWaveProperties props, Clock clock, MeterRegistry metrics) {
        this.parser = parser;
        this.answerer = answerer;
        this.contacts = contacts;
        this.users = users;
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
    public enum Status { DONE, NEEDS_CONFIRMATION, NEEDS_CLARIFICATION, UNSUPPORTED, FAILED }

    /** Live-caption translation during calls: short utterances, target = the listener's app language. */
    public record TranslateRequest(@NotBlank @Size(max = 600) String text, @NotBlank @Size(max = 8) String to, @Size(max = 8) String from) {}
    public record TranslateResult(String text, String to) {}

    private static final Map<String, String> LANG_NAMES = Map.of("en", "English", "te", "Telugu", "ta", "Tamil", "hi", "Hindi",
            "kn", "Kannada", "ml", "Malayalam", "mr", "Marathi", "bn", "Bengali", "gu", "Gujarati", "pa", "Punjabi");

    @Transactional(readOnly = true)
    public TranslateResult translate(AuthenticatedUser me, TranslateRequest req) {
        rateLimiter.check("exi:tr:" + me.userId(), 240, Duration.ofMinutes(1)); // captions fire every few seconds
        String to = LANG_NAMES.getOrDefault(req.to().toLowerCase(), req.to());
        String from = req.from() == null ? null : LANG_NAMES.getOrDefault(req.from().toLowerCase(), req.from());
        String prompt = "Translate the following spoken sentence" + (from == null ? "" : " from " + from) + " into " + to
                + ". Output ONLY the translation, no quotes, no explanation. Keep names and numbers as they are.\n\n" + req.text();
        String out = answerer.answer(new AssistantAnswerer.AnswerContext(prompt, null, List.of(), List.of())).orElse(req.text());
        return new TranslateResult(out.trim(), req.to());
    }
    public record Result(Status status, String action, String message, Map<String, Object> data, UUID confirmationId) {
        static Result of(Status s, String action, String message, Map<String, Object> data) { return new Result(s, action, message, data, null); }
    }

    public AssistantAnswerer.Status status() { return answerer.status(); }

    @Transactional
    public Result handle(AuthenticatedUser me, Request req) {
        rateLimiter.check("exi:" + me.userId(), 60, Duration.ofMinutes(1));
        rateLimiter.check("exi:day:" + me.userId(), props.assistant().dailyQuotaPerUser(), Duration.ofDays(1));
        ZoneId zone = zone(req.timezone());
        Intent intent = parser.parse(req.text(), memory.recall(me.userId(), 20));
        metrics.counter("exiwave.assistant.intent", "type", intent.type().name(), "parser", parser.name()).increment();
        try {
            return switch (intent.type()) {
                case CALL_CONTACT -> planCall(me, intent);
                case ADD_SHOPPING_ITEM -> addItem(me, intent);
                case CREATE_REMINDER -> createReminder(me, intent, zone);
                case SEARCH_YOUTUBE -> Result.of(Status.DONE, "youtube.handoff", "Here's what I found on YouTube.", Map.of(
                        "query", intent.slot("query"),
                        "url", "https://www.youtube.com/results?search_query=" + enc(intent.slot("query")),
                        "note", "Opens the official YouTube app or site; playback stays within YouTube."));
                case SEARCH_SPOTIFY -> Result.of(Status.DONE, "spotify.handoff", "Here's a Spotify search for that.", Map.of(
                        "query", intent.slot("query"),
                        "uri", "spotify:search:" + enc(intent.slot("query")),
                        "url", "https://open.spotify.com/search/" + enc(intent.slot("query")),
                        "note", "Opens the official Spotify app; playback is controlled there."));
                case REMEMBER -> remember(me, intent);
                case UNSUPPORTED -> answerer.answer(new AssistantAnswerer.AnswerContext(req.text(), req.language(), memory.recall(me.userId(), 20),
                                req.history() == null ? List.of() : req.history().stream().map(t -> new AssistantAnswerer.Turn(t.role(), t.content())).toList(),
                                req.chats()))
                        .map(ans -> Result.of(Status.DONE, "chat.answer", ans, Map.of()))
                        .orElseGet(() -> Result.of(Status.UNSUPPORTED, null, answerer.enabled()
                                // Provider configured but the call failed (key/model/quota/network) — say so instead of pretending.
                                ? "I couldn't reach my brain just now. Please try again in a moment — if it keeps happening, the server's AI settings need a look."
                                // No provider configured on this server at all.
                                : "My AI answers are switched off on this server. I can still call a contact, add items to your shopping list, set reminders, or search YouTube and Spotify.",
                                Map.of("aiEnabled", String.valueOf(answerer.enabled()))));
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
        List<Contact> mine = contacts.findByOwnerIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(0, 5000)).getContent();
        Map<UUID, UserDtos.PublicProfile> profiles = users.publicProfiles(mine.stream().map(Contact::getContactUserId).toList());
        String needle = who.toLowerCase(Locale.ROOT).trim();
        List<Map<String, Object>> matches = new ArrayList<>();
        for (Contact c : mine) {
            UserDtos.PublicProfile p = profiles.get(c.getContactUserId());
            String alias = c.getAlias() == null ? "" : c.getAlias().toLowerCase(Locale.ROOT);
            String name = p == null ? "" : p.displayName().toLowerCase(Locale.ROOT);
            boolean exact = alias.equals(needle) || name.equals(needle);
            boolean partial = !exact && (alias.contains(needle) || name.contains(needle));
            if (exact || partial) matches.add(Map.of("userId", c.getContactUserId(), "name", c.getAlias() != null ? c.getAlias() : (p == null ? "" : p.displayName()), "exact", exact));
        }
        List<Map<String, Object>> exact = matches.stream().filter(m -> Boolean.TRUE.equals(m.get("exact"))).toList();
        List<Map<String, Object>> candidates = exact.size() == 1 ? exact : matches;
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
        var saved = lists.addItemInternal(me.userId(), listId, new ListDtos.AddItem(null, item, null));
        String listName = created != null ? created.name() : list.getName();
        return Result.of(Status.DONE, "shopping.add", "Added \"" + saved.getText() + "\" to " + listName + ".", Map.of("listId", listId, "itemId", saved.getId()));
    }

    private Result createReminder(AuthenticatedUser me, Intent intent, ZoneId zone) {
        String when = intent.slot("when");
        Optional<Instant> due = when == null ? Optional.empty() : TimeExpressionParser.parse(when, zone, clock.instant());
        if (due.isEmpty()) return Result.of(Status.NEEDS_CLARIFICATION, "reminder.create", "When should I remind you? For example \"at 6 pm\" or \"tomorrow at 9\".", Map.of());
        String label = intent.slot("task") == null || intent.slot("task").isBlank() ? "Reminder" : intent.slot("task");
        var r = reminders.createInternal(me.userId(), new ListDtos.CreateReminder(null, label, due.get(), zone.getId()));
        return Result.of(Status.DONE, "reminder.create", "I'll remind you at " + due.get().atZone(zone).toLocalTime().withSecond(0).withNano(0) + " (" + zone.getId() + ").",
                Map.of("reminderId", r.getId(), "dueAt", r.getDueAt(), "timezone", zone.getId(), "label", r.getLabel()));
    }

    private Result remember(AuthenticatedUser me, Intent intent) {
        if (!memory.isEnabled(me.userId())) {
            return Result.of(Status.FAILED, "memory.save", "Personal memory is off. Turn it on in settings if you'd like me to remember things.", Map.of("errorCode", ErrorCode.BUSINESS_RULE_VIOLATION.name()));
        }
        var e = memory.add(me, intent.slot("fact"), "ASSISTANT", "exi:remember");
        return Result.of(Status.DONE, "memory.save", "Noted.", Map.of("entryId", e.id()));
    }

    // ------------------------------------------------------------------ helpers

    private static ZoneId zone(String tz) {
        try { return tz == null || tz.isBlank() ? ZoneOffset.UTC : ZoneId.of(tz); } catch (DateTimeException e) { throw ApiException.badRequest("Unknown timezone."); }
    }

    private static String enc(String s) {
        return URLEncoder.encode(s == null ? "" : s, StandardCharsets.UTF_8);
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
