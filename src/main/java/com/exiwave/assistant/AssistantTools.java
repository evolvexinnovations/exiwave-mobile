package com.exiwave.assistant;

import com.exiwave.assistant.AssistantAnswerer.ToolCall;
import com.exiwave.assistant.AssistantAnswerer.ToolSpec;
import com.exiwave.assistant.AssistantService.Result;
import com.exiwave.assistant.AssistantService.Status;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.Contact;
import com.exiwave.contacts.ContactRepository;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos;
import com.exiwave.lists.ListDtos;
import com.exiwave.lists.Reminder;
import com.exiwave.lists.ReminderService;
import com.exiwave.lists.ShoppingList;
import com.exiwave.lists.ShoppingListService;
import com.exiwave.memory.ConversationHistoryService;
import com.exiwave.memory.MemoryService;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Component;

import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * The closed set of tools Exi may run, their JSON schemas, and their execution against the ordinary
 * application services (same ownership and policy checks a button would get). Every executed tool
 * yields an {@link Action} with the persisted record — the model never gets to claim an outcome that
 * did not happen. Control tools (ask_clarification, final_answer, start_call, capability gates) stop
 * the loop with a {@link Finish}.
 */
@Component
public class AssistantTools {
    static final int MAX_ROUNDS = 4;

    /** What really happened for one tool call; {@code record} is the persisted object (null when {@code ok} is false). */
    public record Action(String tool, boolean ok, String summary, Object record, String error) {
        static Action ok(String tool, String summary, Object record) { return new Action(tool, true, summary, record, null); }
        static Action failed(String tool, String error) { return new Action(tool, false, null, null, error); }
    }
    public sealed interface Step permits Done, Finish {}
    /** The tool ran (well or badly); the loop continues and the model sees {@code toolResult}. */
    public record Done(Action action, Map<String, Object> toolResult) implements Step {}
    /** Stop the loop and return this result to the app. */
    public record Finish(Result result) implements Step {}

    /** Everything a tool may need about the current request. */
    public record Ctx(AuthenticatedUser me, AssistantService.Request req, ZoneId zone) {}

    private static final Map<String, Object> NO_ARGS = Map.of("type", "object", "properties", Map.of());

    static Map<String, Object> str(String desc) { return Map.of("type", "string", "description", desc); }
    static Map<String, Object> enm(String desc, String... values) { return Map.of("type", "string", "description", desc, "enum", List.of(values)); }
    static Map<String, Object> integer(String desc) { return Map.of("type", "integer", "description", desc); }
    static Map<String, Object> obj(Map<String, Object> props, String... required) {
        Map<String, Object> m = new LinkedHashMap<>(Map.of("type", "object", "properties", props));
        if (required.length > 0) m.put("required", List.of(required));
        return m;
    }
    static Map<String, Object> props(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    private static final Map<String, Object> WHEN = str("When, as ISO-8601 local date-time in the user's timezone, e.g. 2026-10-26T18:00 (no seconds needed). Compute it from the current time given in the system prompt.");
    private static final Map<String, Object> RECURRENCE = enm("How often it repeats.", "none", "daily", "weekly", "monthly", "yearly", "weekdays");
    private static final Map<String, Object> KIND = enm("reminder = notification; alarm = the phone rings an exact alarm.", "reminder", "alarm");
    private static final Map<String, Object> DAYS_BEFORE = Map.of("type", "array", "items", Map.of("type", "integer"), "description", "Advance reminders in days before the date; 0 = on the day. Default [0].");

    /** The tool list sent to the model. Order is cosmetic. */
    public static final List<ToolSpec> SPECS = List.of(
            new ToolSpec("save_memory", "Persist a fact, preference or decision the user explicitly asked you to remember.", obj(props("fact", str("The fact in one sentence, in the user's words.")), "fact")),
            new ToolSpec("search_memory", "Look up facts the user previously asked you to remember.", obj(props("query", str("Keywords; empty for everything.")))),
            new ToolSpec("search_conversations", "Full-text search of earlier Exi conversations with this user (what was discussed/decided).", obj(props("query", str("Keywords to search for."), "days", integer("How many days back (1-90). Default 30.")), "query")),
            new ToolSpec("create_reminder", "Create a reminder or alarm. Only call when the time is unambiguous; otherwise ask_clarification.", obj(props("title", str("Short title, e.g. 'Call Ravi'."), "when", WHEN, "timezone", str("IANA zone; defaults to the user's."), "recurrence", RECURRENCE, "kind", KIND), "title", "when")),
            new ToolSpec("update_reminder", "Change an existing reminder (find its id with list_reminders first).", obj(props("reminderId", str("Reminder id."), "title", str("New title."), "when", WHEN, "timezone", str("IANA zone."), "recurrence", RECURRENCE, "kind", KIND), "reminderId")),
            new ToolSpec("cancel_reminder", "Cancel a reminder (find its id with list_reminders first).", obj(props("reminderId", str("Reminder id.")), "reminderId")),
            new ToolSpec("list_reminders", "List the user's scheduled reminders and alarms.", obj(props("range", enm("Which ones.", "today", "week", "all")))),
            new ToolSpec("create_important_date", "Save a birthday, anniversary or other yearly date, with optional yearly reminders at 9:00 on the chosen days.", obj(props("label", str("e.g. 'Sister's birthday'."), "relation", str("Who it is about, e.g. 'sister', 'manager'."), "month", integer("1-12"), "day", integer("1-31"), "year", integer("Only if the user said it; never guess."), "remindDaysBefore", DAYS_BEFORE), "label", "month", "day")),
            new ToolSpec("list_important_dates", "List the saved birthdays and important dates.", NO_ARGS),
            new ToolSpec("update_important_date", "Correct a saved important date or its reminder days (find its id with list_important_dates).", obj(props("id", str("Date id."), "label", str("New label."), "relation", str("New relation."), "month", integer("1-12"), "day", integer("1-31"), "year", integer("Year."), "remindDaysBefore", DAYS_BEFORE), "id")),
            new ToolSpec("delete_important_date", "Delete a saved important date and its reminders.", obj(props("id", str("Date id.")), "id")),
            new ToolSpec("resolve_contact", "Find contacts matching a name or relation. Never guess between several matches: ask the user.", obj(props("query", str("Name, alias or relation as the user said it.")), "query")),
            new ToolSpec("start_call", "Start an in-app call with ONE resolved contact. The user will be asked to confirm.", obj(props("contactUserId", str("userId from resolve_contact."), "media", enm("Audio or video.", "audio", "video")), "contactUserId")),
            new ToolSpec("play_media", "Play music or videos INSIDE ExiWave: YouTube (videos, songs) or Spotify (songs, artists, playlists, podcasts). Use for 'play …', 'put on …', 'I want to listen to …'. If the user names no service, use youtube. If they name nothing specific (\"play some songs\"), pick a sensible query from their words and language (e.g. 'latest Telugu hit songs') instead of asking.",
                    obj(props("service", enm("Where to play.", "youtube", "spotify"), "query", str("What to search and play, e.g. 'Arijit Singh romantic songs', 'lo-fi study music', 'Naatu Naatu'.")), "service", "query")),
            new ToolSpec("add_to_shopping_list", "Add one or more items to the user's shopping list (creates a list called 'Shopping' if they have none). Split 'curd and milk' into two items. Use whenever the user wants to buy, get or pick up something, or says 'add … to my list'.",
                    obj(props("items", Map.of("type", "array", "items", Map.of("type", "string"), "description", "Each item on its own, e.g. ['curd', 'milk']. Keep quantities in the text, e.g. '2 kg rice'."),
                            "list", str("List name only if the user named one, e.g. 'groceries'.")), "items")),
            new ToolSpec("show_shopping_list", "Read out what is on the user's shopping list (open items first).", obj(props("list", str("List name if the user named one.")))),
            new ToolSpec("check_off_shopping_item", "Mark items as bought (or remove them when the user says remove/delete).", obj(props(
                    "items", Map.of("type", "array", "items", Map.of("type", "string"), "description", "Items as the user said them."),
                    "remove", Map.of("type", "boolean", "description", "true = delete from the list; false = tick as bought."),
                    "list", str("List name if the user named one.")), "items")),
            new ToolSpec("generate_image", "Create ONE picture from a text description (drawings, photos, logos, wallpapers, cartoons). Each account has a small allowance; the result says how many are left. Never for sexual, violent, hateful or real-person images.",
                    obj(props("prompt", str("Detailed English description of the picture: subject, setting, style, colours, mood.")), "prompt")),
            new ToolSpec("get_weather", "Current weather and a 3-day forecast for a place. Use whenever the user asks about weather, temperature, rain or forecast.", obj(props("place", str("City/place name, e.g. 'Hyderabad' or 'Hyderabad, India'.")), "place")),
            new ToolSpec("web_search", "Search the live web. Use for anything current or outside your knowledge - news, scores, prices, facts about recent events, or anything you are not confident about. Cite what you find; never guess when this is available.", obj(props("query", str("Search query.")), "query")),
            new ToolSpec("ask_clarification", "Ask the user ONE short question when something essential is ambiguous (AM/PM, which contact, which date).", obj(props("question", str("The question."), "options", Map.of("type", "array", "items", Map.of("type", "string"), "description", "Optional quick-reply choices.")), "question")),
            new ToolSpec("final_answer", "Reply to the user. Use after tools have run, or directly for questions and chat.", obj(props("message", str("What to say.")), "message"))
    );

    private final MemoryService memory;
    private final ConversationHistoryService conversations;
    private final ReminderService reminders;
    private final ImportantDateService dates;
    private final ContactRepository contacts;
    private final UserService users;
    private final CommunicationAuthorizationService authz;
    private final AssistantConfirmationRepository confirmations;
    private final ObjectMapper mapper;
    private final Clock clock;
    private final MediaSearch media;
    private final ShoppingListService lists;

    public AssistantTools(MemoryService memory, ConversationHistoryService conversations, ReminderService reminders, ImportantDateService dates,
                          ContactRepository contacts, UserService users, CommunicationAuthorizationService authz,
                          AssistantConfirmationRepository confirmations, ObjectMapper mapper, Clock clock) {
        this(memory, conversations, reminders, dates, contacts, users, authz, confirmations, mapper, clock, MediaSearch.disabled(), null);
    }

    public AssistantTools(MemoryService memory, ConversationHistoryService conversations, ReminderService reminders, ImportantDateService dates,
                          ContactRepository contacts, UserService users, CommunicationAuthorizationService authz,
                          AssistantConfirmationRepository confirmations, ObjectMapper mapper, Clock clock, MediaSearch media) {
        this(memory, conversations, reminders, dates, contacts, users, authz, confirmations, mapper, clock, media, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public AssistantTools(MemoryService memory, ConversationHistoryService conversations, ReminderService reminders, ImportantDateService dates,
                          ContactRepository contacts, UserService users, CommunicationAuthorizationService authz,
                          AssistantConfirmationRepository confirmations, ObjectMapper mapper, Clock clock, MediaSearch media,
                          ShoppingListService lists) {
        this.media = media;
        this.lists = lists;
        this.memory = memory;
        this.conversations = conversations;
        this.reminders = reminders;
        this.dates = dates;
        this.contacts = contacts;
        this.users = users;
        this.authz = authz;
        this.confirmations = confirmations;
        this.mapper = mapper;
        this.clock = clock;
    }

    private com.exiwave.assistant.images.ExiImages images;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setImages(com.exiwave.assistant.images.ExiImages images) { this.images = images; }

    private WebLookup web;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setWeb(WebLookup web) { this.web = web; }

    // ------------------------------------------------------------------ execution

    public Step execute(Ctx ctx, ToolCall call) {
        JsonNode a = call.arguments();
        String tool = call.name();
        try {
            return switch (tool) {
                case "generate_image" -> new Finish(images == null
                        ? Result.of(Status.UNSUPPORTED, "image.generate", "Sorry, I can't create images here yet.", Map.of())
                        : images.generate(ctx.me().userId(), text(a, "prompt", ""), ctx.req().language()));
                case "get_weather" -> {
                    if (web == null) yield failed(tool, "Weather isn't available here yet.");
                    var r = web.weather(text(a, "place", ""));
                    boolean ok = Boolean.TRUE.equals(r.get("ok"));
                    yield ok ? ok(tool, "Weather for " + r.get("place"), r, r) : failed(tool, String.valueOf(r.getOrDefault("error", "Weather lookup failed.")));
                }
                case "web_search" -> {
                    if (web == null) yield failed(tool, "Web search isn't available here yet.");
                    var r = web.search(text(a, "query", ""));
                    boolean ok = Boolean.TRUE.equals(r.get("ok"));
                    yield ok ? ok(tool, "Search results for " + r.get("query"), r, r) : failed(tool, String.valueOf(r.getOrDefault("error", "Search failed.")));
                }
                case "final_answer" -> new Finish(Result.of(Status.DONE, "exi.tools", text(a, "message", "Done."), Map.of()));
                case "ask_clarification" -> new Finish(Result.of(Status.NEEDS_CLARIFICATION, "exi.tools", text(a, "question", "Could you tell me a bit more?"),
                        a.path("options").isArray() && a.path("options").size() > 0 ? Map.of("options", list(a.path("options"))) : Map.of()));
                case "save_memory" -> gate(ctx, "memory").orElseGet(() -> {
                    String fact = text(a, "fact", null);
                    if (fact == null) return failed(tool, "Nothing to remember.");
                    var e = memory.add(ctx.me(), fact, "ASSISTANT", "exi:tool");
                    return ok(tool, "Remembered: " + e.content(), e, Map.of("saved", true, "entryId", e.id()));
                });
                case "search_memory" -> gate(ctx, "memory").orElseGet(() -> {
                    var hits = memory.search(ctx.me().userId(), text(a, "query", ""), 20);
                    return ok(tool, hits.size() + " memory entries", hits, Map.of("entries", hits.stream().map(h -> Map.of("content", h.content(), "savedAt", h.createdAt().toString())).toList()));
                });
                case "search_conversations" -> gate(ctx, "memory").orElseGet(() -> {
                    var hits = conversations.search(ctx.me().userId(), text(a, "query", ""), a.path("days").asInt(30));
                    return ok(tool, hits.size() + " matching turns", hits, Map.of("turns", hits.stream().map(t -> Map.of("role", t.role(), "at", t.at().atZone(ctx.zone()).toLocalDate().toString(), "content", t.content())).toList()));
                });
                case "create_reminder" -> createReminder(ctx, a);
                case "update_reminder" -> updateReminder(ctx, a);
                case "cancel_reminder" -> {
                    Reminder r = reminders.cancelInternal(ctx.me().userId(), uuid(a, "reminderId"));
                    yield ok(tool, "Cancelled \"" + r.getLabel() + "\"", ReminderService.view(r), Map.of("cancelled", true, "title", r.getLabel()));
                }
                case "list_reminders" -> {
                    String range = text(a, "range", "all");
                    ZonedDateTime now = clock.instant().atZone(ctx.zone());
                    Instant until = switch (range) { case "today" -> now.toLocalDate().plusDays(1).atStartOfDay(ctx.zone()).toInstant(); case "week" -> now.plusDays(7).toInstant(); default -> null; };
                    var list = reminders.scheduled(ctx.me().userId(), until).stream().map(ReminderService::view).toList();
                    yield ok(tool, list.size() + " reminders", list, Map.of("reminders", list.stream().map(v -> Map.of("reminderId", v.id(), "title", v.label(), "at", v.at(), "kind", v.kind(), "recurrence", v.recurrence())).toList()));
                }
                case "create_important_date" -> {
                    var v = dates.create(ctx.me().userId(), new ImportantDateService.DateRequest(text(a, "label", "Important date"), text(a, "relation", null),
                            a.path("month").asInt(), a.path("day").asInt(), a.hasNonNull("year") ? a.path("year").asInt() : null, ints(a.path("remindDaysBefore")), ctx.zone().getId()));
                    yield ok(tool, "Saved " + v.label() + " (" + monthDay(v.month(), v.day()) + ")", v, dateResult(v));
                }
                case "list_important_dates" -> {
                    var list = dates.list(ctx.me().userId());
                    yield ok(tool, list.size() + " dates", list, Map.of("dates", list.stream().map(AssistantTools::dateResult).toList()));
                }
                case "update_important_date" -> {
                    UUID id = uuid(a, "id");
                    var cur = dates.find(ctx.me().userId(), id).orElseThrow(() -> ApiException.notFound("Important date"));
                    var v = dates.update(ctx.me().userId(), id, new ImportantDateService.DateRequest(text(a, "label", cur.label()), text(a, "relation", cur.relation()),
                            a.hasNonNull("month") ? a.path("month").asInt() : cur.month(), a.hasNonNull("day") ? a.path("day").asInt() : cur.day(),
                            a.hasNonNull("year") ? a.path("year").asInt() : cur.year(), a.has("remindDaysBefore") ? ints(a.path("remindDaysBefore")) : cur.remindDaysBefore(), cur.timezone()));
                    yield ok(tool, "Updated " + v.label() + " (" + monthDay(v.month(), v.day()) + ")", v, dateResult(v));
                }
                case "delete_important_date" -> {
                    UUID id = uuid(a, "id");
                    var cur = dates.find(ctx.me().userId(), id).orElseThrow(() -> ApiException.notFound("Important date"));
                    dates.delete(ctx.me().userId(), id);
                    yield ok(tool, "Deleted " + cur.label(), Map.of("id", id, "label", cur.label()), Map.of("deleted", true));
                }
                case "resolve_contact" -> {
                    var c = resolveContacts(ctx.me(), text(a, "query", ""));
                    yield ok(tool, c.size() + " matches", c, Map.of("candidates", c));
                }
                case "start_call" -> startCall(ctx, a);
                case "play_media" -> new Finish(playMedia(text(a, "service", "youtube"), text(a, "query", null)));
                case "add_to_shopping_list" -> addToList(ctx, a);
                case "show_shopping_list" -> showList(ctx, a);
                case "check_off_shopping_item" -> checkOff(ctx, a);
                default -> failed(tool, "Unknown tool.");
            };
        } catch (ApiException e) {
            return failed(tool, e.getMessage());
        } catch (IllegalArgumentException | DateTimeException e) {
            return failed(tool, e.getMessage() == null ? "Invalid arguments." : e.getMessage());
        }
    }

    private Step createReminder(Ctx ctx, JsonNode a) {
        ZoneId zone = zone(a, ctx.zone());
        Instant due = when(a.path("when").asText(null), zone);
        if (due == null) return failed("create_reminder", "I couldn't work out the time. Ask the user for a specific time.");
        var r = reminders.createInternal(ctx.me().userId(), new ListDtos.CreateReminder(null, text(a, "title", "Reminder"), due, zone.getId(), kind(a), recurrence(a), null));
        var v = ReminderService.view(r);
        return ok("create_reminder", (v.kind() == Reminder.Kind.ALARM ? "Alarm" : "Reminder") + " \"" + v.label() + "\" set for " + v.at()
                + (v.recurrence() == Reminder.Recurrence.NONE ? "" : ", repeats " + v.recurrence().name().toLowerCase()), v, reminderResult(v));
    }

    private Step updateReminder(Ctx ctx, JsonNode a) {
        UUID id = uuid(a, "reminderId");
        Reminder cur = reminders.find(ctx.me().userId(), id).orElseThrow(() -> ApiException.notFound("Reminder"));
        ZoneId zone = zone(a, cur.zone());
        Instant due = a.hasNonNull("when") ? when(a.path("when").asText(), zone) : null;
        if (a.hasNonNull("when") && due == null) return failed("update_reminder", "I couldn't work out the new time.");
        var r = reminders.updateInternal(ctx.me().userId(), id, new ListDtos.UpdateReminder(text(a, "title", null), due, a.hasNonNull("timezone") ? zone.getId() : null, kind(a), recurrence(a)));
        var v = ReminderService.view(r);
        return ok("update_reminder", "Updated \"" + v.label() + "\" → " + v.at(), v, reminderResult(v));
    }

    private Step startCall(Ctx ctx, JsonNode a) {
        UUID target = uuid(a, "contactUserId");
        Contact c = contacts.findByOwnerIdOrderByCreatedAtDesc(ctx.me().userId(), PageRequest.of(0, 5000)).getContent().stream()
                .filter(x -> x.getContactUserId().equals(target)).findFirst().orElseThrow(() -> ApiException.notFound("Contact"));
        String name = c.getAlias() != null ? c.getAlias() : Optional.ofNullable(users.publicProfiles(List.of(target)).get(target)).map(UserDtos.PublicProfile::displayName).orElse("them");
        String media = "video".equalsIgnoreCase(text(a, "media", "audio")) ? "VIDEO" : "AUDIO";
        if (!authz.authorize(ctx.me().userId(), target, Channel.CALL).authorized()) return failed("start_call", name + " can't be called right now.");
        Instant now = clock.instant();
        AssistantConfirmation conf = confirmations.save(new AssistantConfirmation(ctx.me().userId(), "CALL", json(Map.of("calleeId", target.toString(), "media", media)), now, now.plus(AssistantService.CONFIRM_TTL)));
        return new Finish(new Result(Status.NEEDS_CONFIRMATION, "call", "Call " + name + (media.equals("VIDEO") ? " on video?" : "?"),
                Map.of("calleeId", target, "name", name, "media", media), conf.getId(), List.of(), null));
    }

    /**
     * The in-app player handoff. Ends the turn: the app shows a play card and opens its player inside ExiWave.
     * The message never claims something is already playing — the app starts it.
     */
    Result playMedia(String service, String query) {
        String svc = "spotify".equalsIgnoreCase(service) ? "spotify" : "youtube";
        String q = MediaSearch.clean(query);
        if (q.isEmpty()) return Result.of(Status.NEEDS_CLARIFICATION, svc + ".handoff", "What would you like me to play?", Map.of());
        Map<String, Object> data = media.data(svc, q);
        String title = data.get("title") instanceof String t && !t.isBlank() ? t : q;
        String msg = svc.equals("spotify") ? "Opening \"" + q + "\" in Spotify here — tap to play." : "Here's \"" + title + "\" on YouTube — tap to play.";
        return Result.of(Status.DONE, svc + ".handoff", msg, data);
    }

    /** Contact candidates for a name/alias/relation; exact matches win when there is exactly one. */
    public List<Map<String, Object>> resolveContacts(AuthenticatedUser me, String who) {
        String needle = who == null ? "" : who.toLowerCase(Locale.ROOT).replaceFirst("^my\\s+", "").trim();
        if (needle.isEmpty()) return List.of();
        List<Contact> mine = contacts.findByOwnerIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(0, 5000)).getContent();
        Map<UUID, UserDtos.PublicProfile> profiles = users.publicProfiles(mine.stream().map(Contact::getContactUserId).toList());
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
        return exact.size() == 1 ? exact : matches;
    }

    // ------------------------------------------------------------------ shopping lists

    static List<String> items(JsonNode a) {
        List<String> out = new ArrayList<>();
        JsonNode n = a.path("items");
        if (n.isArray()) n.forEach(x -> { String v = x.asText("").trim(); if (!v.isEmpty()) out.addAll(splitItems(v)); });
        else if (n.isTextual()) out.addAll(splitItems(n.asText()));
        return out.stream().map(v -> v.length() > 200 ? v.substring(0, 200) : v).distinct().limit(30).toList();
    }

    /** "curd, milk and 2 kg rice" -> [curd, milk, 2 kg rice]. */
    static List<String> splitItems(String text) {
        List<String> out = new ArrayList<>();
        for (String part : text.split("\\s*(?:,|;|\\band\\b|&|\\+)\\s*")) {
            String v = part.trim().replaceAll("^(?:some|a|an|the)\\s+", "").replaceAll("[.!?]+$", "").trim();
            if (!v.isEmpty()) out.add(v);
        }
        return out;
    }

    private ShoppingList listFor(Ctx ctx, String name, boolean create) {
        UUID me = ctx.me().userId();
        String wanted = name == null || name.isBlank() ? null : name.trim();
        ShoppingList l = lists.resolveForAssistant(me, wanted);
        if (l != null && (wanted == null || l.getName().equalsIgnoreCase(wanted))) return l;
        if (!create) return wanted == null ? l : null;
        var created = lists.create(ctx.me(), new ListDtos.CreateList(wanted == null ? "Shopping" : wanted));
        return lists.resolveForAssistant(me, created.name());
    }

    private Step addToList(Ctx ctx, JsonNode a) {
        if (lists == null) return failed("add_to_shopping_list", "Shopping lists are not available.");
        List<String> want = items(a);
        if (want.isEmpty()) return new Finish(Result.of(Status.NEEDS_CLARIFICATION, "exi.tools", "What should I add to your list?", Map.of()));
        ShoppingList l = listFor(ctx, text(a, "list", null), true);
        List<String> added = new ArrayList<>();
        for (String it : want) {
            try { added.add(lists.addItemInternal(ctx.me().userId(), l.getId(), new ListDtos.AddItem(null, it, null)).getText()); }
            catch (ApiException e) { return failed("add_to_shopping_list", e.getMessage()); }
        }
        String summary = "Added " + join(added) + " to " + l.getName() + ".";
        return ok("add_to_shopping_list", summary, Map.of("listId", l.getId(), "listName", l.getName(), "items", added),
                Map.of("list", l.getName(), "listId", l.getId().toString(), "added", added));
    }

    private Step showList(Ctx ctx, JsonNode a) {
        if (lists == null) return failed("show_shopping_list", "Shopping lists are not available.");
        ShoppingList l = listFor(ctx, text(a, "list", null), false);
        if (l == null) return ok("show_shopping_list", "No shopping list yet.", Map.of(), Map.of("list", "", "open", List.of(), "bought", List.of()));
        var detail = lists.get(ctx.me(), l.getId());
        List<String> open = detail.items().stream().filter(i -> !i.completed()).map(i -> i.quantity() == null ? i.text() : i.quantity() + " " + i.text()).toList();
        List<String> bought = detail.items().stream().filter(ListDtos.ItemView::completed).map(ListDtos.ItemView::text).toList();
        return ok("show_shopping_list", open.isEmpty() ? l.getName() + " is empty." : l.getName() + ": " + join(open) + ".",
                Map.of("listId", l.getId(), "listName", l.getName(), "open", open),
                Map.of("list", l.getName(), "listId", l.getId().toString(), "open", open, "bought", bought));
    }

    private Step checkOff(Ctx ctx, JsonNode a) {
        if (lists == null) return failed("check_off_shopping_item", "Shopping lists are not available.");
        ShoppingList l = listFor(ctx, text(a, "list", null), false);
        if (l == null) return failed("check_off_shopping_item", "There is no shopping list yet.");
        boolean remove = a.path("remove").asBoolean(false);
        var detail = lists.get(ctx.me(), l.getId());
        List<String> done = new ArrayList<>();
        List<String> missing = new ArrayList<>();
        for (String it : items(a)) {
            String w = it.toLowerCase(Locale.ROOT);
            var match = detail.items().stream().filter(i -> i.text().equalsIgnoreCase(it)).findFirst()
                    .or(() -> detail.items().stream().filter(i -> i.text().toLowerCase(Locale.ROOT).contains(w) || w.contains(i.text().toLowerCase(Locale.ROOT))).findFirst());
            if (match.isEmpty()) { missing.add(it); continue; }
            if (remove) lists.removeItem(ctx.me(), l.getId(), match.get().id());
            else lists.updateItem(ctx.me(), l.getId(), match.get().id(), new ListDtos.UpdateItem(null, null, true));
            done.add(match.get().text());
        }
        String verb = remove ? "Removed " : "Ticked off ";
        String summary = done.isEmpty() ? "None of those are on " + l.getName() + "." : verb + join(done) + (missing.isEmpty() ? "." : "; not on the list: " + join(missing) + ".");
        return ok("check_off_shopping_item", summary, Map.of("listId", l.getId(), "done", done, "missing", missing),
                Map.of("list", l.getName(), "done", done, "missing", missing, "removed", remove));
    }

    static String join(List<String> xs) {
        if (xs.isEmpty()) return "";
        if (xs.size() == 1) return xs.get(0);
        return String.join(", ", xs.subList(0, xs.size() - 1)) + " and " + xs.get(xs.size() - 1);
    }

    // ------------------------------------------------------------------ capability gate

    /** Memory-backed tools need the Memory setting on; when it is off the app gets NEEDS_CAPABILITY with the request echoed. */
    private Optional<Step> gate(Ctx ctx, String capability) {
        if ("memory".equals(capability) && memory.isEnabled(ctx.me().userId())) return Optional.empty();
        return Optional.of(new Finish(new Result(Status.NEEDS_CAPABILITY, "exi.tools",
                "I can remember things and look back at our conversations once personal memory is on. Turn it on and ask me again.",
                Map.of("request", request(ctx.req())), null, List.of(), capability)));
    }

    static Map<String, Object> request(AssistantService.Request req) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("text", req.text());
        if (req.timezone() != null) m.put("timezone", req.timezone());
        if (req.language() != null) m.put("language", req.language());
        return m;
    }

    // ------------------------------------------------------------------ helpers

    private static Step ok(String tool, String summary, Object record, Map<String, Object> toolResult) {
        Map<String, Object> r = new LinkedHashMap<>(Map.of("ok", true));
        r.putAll(toolResult);
        return new Done(Action.ok(tool, summary, record), r);
    }

    private static Step failed(String tool, String error) {
        return new Done(Action.failed(tool, error), Map.of("ok", false, "error", error));
    }

    static Map<String, Object> reminderResult(ListDtos.ReminderView v) {
        return Map.of("reminderId", v.id(), "title", v.label(), "at", v.at(), "timezone", v.timezone(), "kind", v.kind(), "recurrence", v.recurrence());
    }

    static Map<String, Object> dateResult(ImportantDateService.DateView v) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", v.id()); m.put("label", v.label()); m.put("relation", v.relation() == null ? "" : v.relation()); m.put("month", v.month()); m.put("day", v.day());
        m.put("year", v.year() == null ? "" : v.year()); m.put("remindDaysBefore", v.remindDaysBefore()); m.put("nextOccurrence", v.nextOccurrence().toString());
        m.put("remindersScheduled", v.reminders().stream().map(ListDtos.ReminderView::at).toList());
        return m;
    }

    static String monthDay(int month, int day) { return Month.of(month).getDisplayName(java.time.format.TextStyle.FULL, Locale.ENGLISH) + " " + day; }

    /** Accepts ISO local date-time, offset/zoned date-time, a bare date (→ 09:00) or the small natural forms TimeExpressionParser knows. */
    Instant when(String s, ZoneId zone) {
        if (s == null || s.isBlank()) return null;
        String t = s.trim();
        try { return OffsetDateTime.parse(t).toInstant(); } catch (DateTimeException ignored) {}
        try { return ZonedDateTime.parse(t).toInstant(); } catch (DateTimeException ignored) {}
        try { return LocalDateTime.parse(t).atZone(zone).toInstant(); } catch (DateTimeException ignored) {}
        try { return LocalDateTime.parse(t, DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")).atZone(zone).toInstant(); } catch (DateTimeException ignored) {}
        try { return LocalDate.parse(t).atTime(9, 0).atZone(zone).toInstant(); } catch (DateTimeException ignored) {}
        return TimeExpressionParser.parse(t, zone, clock.instant()).orElse(null);
    }

    private static ZoneId zone(JsonNode a, ZoneId dflt) {
        String tz = a.path("timezone").asText(null);
        if (tz == null || tz.isBlank()) return dflt;
        try { return ZoneId.of(tz); } catch (DateTimeException e) { throw ApiException.badRequest("Unknown timezone."); }
    }
    private static Reminder.Kind kind(JsonNode a) { String k = a.path("kind").asText(null); return k == null || k.isBlank() ? null : Reminder.Kind.valueOf(k.trim().toUpperCase(Locale.ROOT)); }
    private static Reminder.Recurrence recurrence(JsonNode a) { String r = a.path("recurrence").asText(null); return r == null || r.isBlank() ? null : Reminder.Recurrence.valueOf(r.trim().toUpperCase(Locale.ROOT)); }
    private static String text(JsonNode a, String key, String dflt) { String v = a.path(key).isValueNode() ? a.path(key).asText() : null; return v == null || v.isBlank() ? dflt : v.trim(); }
    private static UUID uuid(JsonNode a, String key) {
        String v = text(a, key, null);
        if (v == null) throw ApiException.badRequest("Missing " + key + ".");
        try { return UUID.fromString(v); } catch (IllegalArgumentException e) { throw ApiException.badRequest("Invalid " + key + "."); }
    }
    private static List<Integer> ints(JsonNode n) {
        if (n == null || !n.isArray()) return null;
        List<Integer> out = new ArrayList<>();
        n.forEach(x -> { if (x.canConvertToInt()) out.add(x.asInt()); });
        return out;
    }
    private static List<String> list(JsonNode n) { List<String> out = new ArrayList<>(); n.forEach(x -> out.add(x.asText())); return out; }
    private String json(Map<String, String> m) { try { return mapper.writeValueAsString(m); } catch (Exception e) { throw new IllegalStateException(e); } }
    String json(Object o) { try { return mapper.writeValueAsString(o); } catch (Exception e) { return "{\"ok\":false,\"error\":\"unserialisable\"}"; } }
}
