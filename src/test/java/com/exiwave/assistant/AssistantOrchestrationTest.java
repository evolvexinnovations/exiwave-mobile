package com.exiwave.assistant;

import com.exiwave.assistant.AssistantAnswerer.Reply;
import com.exiwave.assistant.AssistantAnswerer.ToolCall;
import com.exiwave.assistant.AssistantAnswerer.ToolSpec;
import com.exiwave.assistant.AssistantService.Status;
import com.exiwave.calls.CallService;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.Contact;
import com.exiwave.contacts.ContactRepository;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos;
import com.exiwave.lists.ListDtos;
import com.exiwave.lists.Reminder;
import com.exiwave.lists.ReminderService;
import com.exiwave.lists.ShoppingListService;
import com.exiwave.memory.ConversationHistoryService;
import com.exiwave.memory.MemoryService;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.exiwave.privacy.Decision;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.data.domain.PageImpl;

import java.time.*;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Tool orchestration end to end with a scripted model: the loop, the persisted actions, honesty on failure, gates. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class AssistantOrchestrationTest {
    @Mock MemoryService memory;
    @Mock ConversationHistoryService conversations;
    @Mock ReminderService reminders;
    @Mock ImportantDateService dates;
    @Mock ContactRepository contacts;
    @Mock UserService users;
    @Mock CommunicationAuthorizationService authz;
    @Mock AssistantConfirmationRepository confirmations;
    @Mock CallService calls;
    @Mock ShoppingListService lists;
    @Mock RateLimiter rateLimiter;
    @Mock AuditService audit;
    @Mock ExiWaveProperties props;

    private final ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();
    private final Instant t0 = Instant.parse("2026-10-25T04:30:00Z");   // 10:00 IST
    private final Clock clock = Clock.fixed(t0, ZoneOffset.UTC);
    private final UUID uid = UUID.randomUUID();
    private final AuthenticatedUser me = new AuthenticatedUser(uid, UUID.randomUUID(), UUID.randomUUID());

    /** Scripted model: each call to complete() pops the next reply; records every message list it was given. */
    static class ScriptedAnswerer implements AssistantAnswerer {
        final Deque<Optional<Reply>> script = new ArrayDeque<>();
        final List<List<Map<String, Object>>> seen = new ArrayList<>();
        ScriptedAnswerer then(Reply r) { script.add(Optional.ofNullable(r)); return this; }
        ScriptedAnswerer thenFail() { script.add(Optional.empty()); return this; }
        @Override public Optional<String> answer(AnswerContext ctx) { return Optional.empty(); }
        @Override public Optional<Reply> complete(List<Map<String, Object>> messages, List<ToolSpec> tools) {
            seen.add(new ArrayList<>(messages));
            return script.isEmpty() ? Optional.empty() : script.pop();
        }
        @Override public Status status() { return new Status(true, "secret-model-v9", null, null, null); }
    }

    private ScriptedAnswerer model;
    private AssistantService service;

    private ToolCall call(String name, String json) {
        try { return new ToolCall("c" + UUID.randomUUID().toString().substring(0, 4), name, mapper.readTree(json)); } catch (Exception e) { throw new RuntimeException(e); }
    }
    private static Reply tools(ToolCall... calls) { return new Reply("", List.of(calls)); }
    private static Reply say(String s) { return new Reply(s, List.of()); }

    @BeforeEach
    void setUp() {
        model = new ScriptedAnswerer();
        when(props.assistant()).thenReturn(new ExiWaveProperties.Assistant("openai-compatible", new ExiWaveProperties.Assistant.OpenAi("u", "k", "m"), Duration.ofSeconds(5), 500));
        when(memory.isEnabled(uid)).thenReturn(true);
        when(memory.recall(eq(uid), anyInt())).thenReturn(List.of("Prefers morning meetings"));
        when(conversations.recent(eq(uid), anyInt())).thenReturn(List.of());
        when(conversations.record(any(), any(), any(), any())).thenReturn(true);
        // 28 Dec: like the real limiter, the first copy of a question gets through (the repeat guard uses tryAcquire).
        lenient().when(rateLimiter.tryAcquire(anyString(), anyInt(), any())).thenReturn(true);
        when(reminders.createInternal(eq(uid), any())).thenAnswer(inv -> {
            ListDtos.CreateReminder r = inv.getArgument(1);
            return new Reminder(uid, null, r.label(), r.dueAt(), r.timezone(), r.kind(), r.recurrence(), r.importantDateId(), t0);
        });
        AssistantTools tools = new AssistantTools(memory, conversations, reminders, dates, contacts, users, authz, confirmations, mapper, clock, MediaSearch.disabled(), lists);
        service = new AssistantService(new RuleBasedIntentParser(), model, tools, conversations, new CapabilityRegistry(memory, props), authz, calls, lists,
                reminders, memory, confirmations, rateLimiter, audit, mapper, props, clock, new SimpleMeterRegistry());
    }

    @Test
    void playMediaToolHandsOffToTheInAppPlayer() {
        model.then(tools(call("play_media", "{\"service\":\"spotify\",\"query\":\"latest telugu hits\"}")));
        var res = service.handle(me, new AssistantService.Request("put on some telugu songs on spotify for me", "Asia/Kolkata"));
        assertThat(res.status()).isEqualTo(AssistantService.Status.DONE);
        assertThat(res.action()).isEqualTo("spotify.handoff");
        assertThat(res.data()).containsEntry("query", "latest telugu hits").containsEntry("url", "https://open.spotify.com/search/latest%20telugu%20hits");
        assertThat(res.message()).doesNotContainIgnoringCase("can't");
    }

    @Test
    void theModelIsToldItCanPlayMusic() {
        model.then(tools(call("play_media", "{\"service\":\"youtube\",\"query\":\"lo-fi study music\"}")));
        var res = service.handle(me, new AssistantService.Request("i want to listen to something calm", "Asia/Kolkata"));
        assertThat(res.action()).isEqualTo("youtube.handoff");
        assertThat(res.data().get("url")).isEqualTo("https://m.youtube.com/results?search_query=lo-fi%20study%20music");
        String system = String.valueOf(model.seen.get(0).get(0).get("content"));
        assertThat(system).contains("play_media").contains("YouTube and Spotify");
    }

    @Test
    void ruleParsedMusicSkipsTheModelAndStillPlays() {
        var res = service.handle(me, new AssistantService.Request("play songs in YouTube", "Asia/Kolkata"));
        assertThat(res.action()).isEqualTo("youtube.handoff");
        assertThat(res.data()).containsEntry("query", "songs");
        assertThat(model.seen).isEmpty();
    }

    @Test
    void reminderToolRoundTripPersistsWithTimezoneRecurrenceAndKind() {
        model.then(tools(call("create_reminder", "{\"title\":\"Review schedule\",\"when\":\"2026-10-26T09:00\",\"recurrence\":\"weekly\",\"kind\":\"alarm\"}")))
             .then(say("Done — every Monday at 9:00 AM I'll ring an alarm to review your schedule."));

        var res = service.handle(me, new AssistantService.Request("remind me every Monday at 9 to review my schedule", "Asia/Kolkata"));

        assertThat(res.status()).isEqualTo(Status.DONE);
        assertThat(res.message()).contains("every Monday");
        assertThat(res.actions()).hasSize(1);
        assertThat(res.actions().get(0).ok()).isTrue();
        var view = (ListDtos.ReminderView) res.actions().get(0).record();
        assertThat(view.kind()).isEqualTo(Reminder.Kind.ALARM);
        assertThat(view.recurrence()).isEqualTo(Reminder.Recurrence.WEEKLY);
        assertThat(view.timezone()).isEqualTo("Asia/Kolkata");
        assertThat(view.dueAt()).isEqualTo(Instant.parse("2026-10-26T03:30:00Z"));   // 09:00 IST
        assertThat(view.at()).isEqualTo("2026-10-26T09:00:00+05:30");

        // round trip: the model got the tool result back as a tool message carrying the persisted id
        List<Map<String, Object>> second = model.seen.get(1);
        assertThat(second.get(second.size() - 1)).containsEntry("role", "tool");
        assertThat((String) second.get(second.size() - 1).get("content")).contains("\"ok\":true").contains(view.id().toString());
        // system prompt: persona, current local time, memory facts, no model name
        String system = (String) second.get(0).get("content");
        assertThat(system).contains("I'm Exi").contains("Timezone: Asia/Kolkata").contains("Prefers morning meetings").doesNotContain("secret-model");
        // both turns are stored in server-side history
        verify(conversations).record(eq(uid), eq("user"), eq("remind me every Monday at 9 to review my schedule"), isNull());
        verify(conversations).record(eq(uid), eq("assistant"), contains("every Monday"), isNull());
    }

    @Test
    void partialFailureIsReportedHonestlyWithOneOkAndOneFailedAction() {
        var saved = new ImportantDateService.DateView(UUID.randomUUID(), "Manager's birthday", "manager", 12, 10, null, List.of(2), LocalDate.of(2026, 12, 10),
                "Asia/Kolkata", List.of(), t0, t0);
        when(dates.create(eq(uid), any())).thenReturn(saved);
        when(reminders.createInternal(eq(uid), any())).thenThrow(ApiException.badRequest("Reminder limit reached."));
        model.then(tools(call("create_important_date", "{\"label\":\"Manager's birthday\",\"relation\":\"manager\",\"month\":12,\"day\":10,\"remindDaysBefore\":[2]}"),
                         call("create_reminder", "{\"title\":\"Buy a gift\",\"when\":\"2026-12-08T09:00\"}")))
             .then(say("I saved your manager's birthday (December 10) with a reminder two days before, but I couldn't add the gift reminder: you've hit the reminder limit."));

        var res = service.handle(me, new AssistantService.Request("remember my manager's birthday is Dec 10, remind me 2 days before and to buy a gift", "Asia/Kolkata"));

        assertThat(res.status()).isEqualTo(Status.DONE);
        assertThat(res.actions()).extracting(AssistantTools.Action::tool).containsExactly("create_important_date", "create_reminder");
        assertThat(res.actions().get(0).ok()).isTrue();
        assertThat(res.actions().get(0).record()).isEqualTo(saved);
        assertThat(res.actions().get(1).ok()).isFalse();
        assertThat(res.actions().get(1).error()).isEqualTo("Reminder limit reached.");
        assertThat(res.actions().get(1).record()).isNull();
        // the model saw the failure before phrasing its answer
        List<Map<String, Object>> last = model.seen.get(1);
        assertThat((String) last.get(last.size() - 1).get("content")).contains("\"ok\":false").contains("Reminder limit reached.");
    }

    @Test
    void memoryOffYieldsNeedsCapabilityWithOriginalRequestEchoed() {
        when(memory.isEnabled(uid)).thenReturn(false);
        model.then(tools(call("save_memory", "{\"fact\":\"I prefer morning meetings\"}")));

        var res = service.handle(me, new AssistantService.Request("remember that I prefer morning meetings", "Asia/Kolkata", "en", null));

        assertThat(res.status()).isEqualTo(Status.NEEDS_CAPABILITY);
        assertThat(res.capability()).isEqualTo("memory");
        @SuppressWarnings("unchecked") Map<String, Object> echoed = (Map<String, Object>) res.data().get("request");
        assertThat(echoed).containsEntry("text", "remember that I prefer morning meetings").containsEntry("timezone", "Asia/Kolkata").containsEntry("language", "en");
        verify(memory, never()).add(any(), any(), any(), any());
        verify(conversations, never()).record(any(), any(), any(), any());
        // the prompt told the model memory is off
        assertThat((String) model.seen.get(0).get(0).get("content")).contains("Personal memory is OFF");
        // and the capability registry agrees
        assertThat(service.capabilities(me)).filteredOn(c -> c.id().equals("memory")).first().satisfies(c -> { assertThat(c.enabled()).isFalse(); assertThat(c.implemented()).isTrue(); });
    }

    @Test
    void conversationSearchFeedsHitsBackToTheModel() {
        when(conversations.search(uid, "project decision", 7)).thenReturn(List.of(
                new ConversationHistoryService.TurnView("user", "let's go with vendor B for the project", t0.minus(Duration.ofDays(5))),
                new ConversationHistoryService.TurnView("assistant", "Noted: vendor B.", t0.minus(Duration.ofDays(5)))));
        model.then(tools(call("search_conversations", "{\"query\":\"project decision\",\"days\":7}")))
             .then(say("Last week you decided to go with vendor B for the project."));

        var res = service.handle(me, new AssistantService.Request("what did we decide about the project last week?", "Asia/Kolkata"));

        assertThat(res.status()).isEqualTo(Status.DONE);
        assertThat(res.message()).contains("vendor B");
        assertThat(res.actions()).hasSize(1);
        assertThat(res.actions().get(0).ok()).isTrue();
        List<Map<String, Object>> second = model.seen.get(1);
        assertThat((String) second.get(second.size() - 1).get("content")).contains("vendor B").contains("2026-10-20");
    }

    @Test
    void clarificationAndCallConfirmationStopTheLoop() {
        model.then(tools(call("ask_clarification", "{\"question\":\"6 in the morning or evening?\",\"options\":[\"6:00 AM\",\"6:00 PM\"]}")));
        var q = service.handle(me, new AssistantService.Request("remind me to call Ravi at 6", "Asia/Kolkata"));
        assertThat(q.status()).isEqualTo(Status.NEEDS_CLARIFICATION);
        assertThat(q.message()).isEqualTo("6 in the morning or evening?");
        assertThat(q.data().get("options")).isEqualTo(List.of("6:00 AM", "6:00 PM"));

        UUID ravi = UUID.randomUUID();
        when(contacts.findByOwnerIdOrderByCreatedAtDesc(eq(uid), any())).thenReturn(new PageImpl<>(List.of(new Contact(uid, ravi, "Ravi", t0))));
        when(users.publicProfiles(anyList())).thenReturn(Map.of());
        when(authz.authorize(eq(uid), eq(ravi), any())).thenReturn(new Decision(true, true, Decision.Reason.ALLOWED, 1));
        when(confirmations.save(any())).thenAnswer(inv -> inv.getArgument(0));
        model.then(tools(call("resolve_contact", "{\"query\":\"Ravi\"}")))
             .then(tools(call("start_call", "{\"contactUserId\":\"" + ravi + "\",\"media\":\"audio\"}")));
        var c = service.handle(me, new AssistantService.Request("call Ravi", "Asia/Kolkata"));
        assertThat(c.status()).isEqualTo(Status.NEEDS_CONFIRMATION);
        assertThat(c.confirmationId()).isNotNull();
        assertThat(c.data()).containsEntry("calleeId", ravi).containsEntry("name", "Ravi").containsEntry("media", "AUDIO");
        assertThat(c.actions()).extracting(AssistantTools.Action::tool).containsExactly("resolve_contact");
        verify(calls, never()).initiate(any(), any());   // nothing dialled until /confirm
    }

    @Test
    void providerDownFallsBackToRulesAndNeverInventsSuccess() {
        model.thenFail();
        var res = service.handle(me, new AssistantService.Request("remind me at 6 pm to water the plants", "Asia/Kolkata"));
        assertThat(res.status()).isEqualTo(Status.DONE);
        assertThat(res.action()).isEqualTo("reminder.create");
        assertThat(res.actions()).hasSize(1);
        ArgumentCaptor<ListDtos.CreateReminder> cap = ArgumentCaptor.forClass(ListDtos.CreateReminder.class);
        verify(reminders).createInternal(eq(uid), cap.capture());
        assertThat(cap.getValue().dueAt()).isEqualTo(Instant.parse("2026-10-25T12:30:00Z"));

        // provider dies after one tool ran: report what happened from the persisted actions, not from imagination
        model.then(tools(call("create_reminder", "{\"title\":\"Pay rent\",\"when\":\"2026-11-01T09:00\"}"))).thenFail();
        var mid = service.handle(me, new AssistantService.Request("remind me to pay rent on Nov 1 and tell me a joke", "Asia/Kolkata"));
        assertThat(mid.status()).isEqualTo(Status.DONE);
        assertThat(mid.message()).startsWith(AssistantService.UNREACHABLE).contains("Pay rent");
        assertThat(mid.actions()).hasSize(1);

        // unknown chit-chat with the provider down → honest UNSUPPORTED, no model name anywhere
        model.thenFail();
        var chat = service.handle(me, new AssistantService.Request("tell me a joke", "Asia/Kolkata"));
        assertThat(chat.status()).isEqualTo(Status.UNSUPPORTED);
        assertThat(chat.message()).doesNotContain("secret-model");
        assertThat(service.status().diagnostics()).containsEntry("model", "secret-model-v9");
    }

    @Test
    void roundBudgetIsCappedAndSummarisedFromActions() {
        for (int i = 0; i < 6; i++) model.then(tools(call("list_reminders", "{\"range\":\"today\"}")));
        when(reminders.scheduled(eq(uid), any())).thenReturn(List.of());
        var res = service.handle(me, new AssistantService.Request("what's on today?", "Asia/Kolkata"));
        assertThat(res.actions()).hasSize(AssistantTools.MAX_ROUNDS);
        assertThat(res.status()).isEqualTo(Status.DONE);
        assertThat(model.seen).hasSize(AssistantTools.MAX_ROUNDS + 1);   // + the final no-tools phrasing call
    }

    // ------------------------------------------------------------------ shopping lists (Exi used to say it had none)

    private com.exiwave.lists.ShoppingList stubList(String name) {
        var l = new com.exiwave.lists.ShoppingList(uid, name, t0);
        when(lists.resolveForAssistant(eq(uid), any())).thenReturn(l);
        when(lists.addItemInternal(eq(uid), eq(l.getId()), any())).thenAnswer(inv -> {
            ListDtos.AddItem it = inv.getArgument(2);
            return new com.exiwave.lists.ShoppingListItem(l.getId(), null, it.text(), it.quantity(), uid, t0);
        });
        return l;
    }

    @Test
    void addToShoppingListAddsEachItemAndReportsWhatReallyHappened() {
        var l = stubList("Shopping");
        model.then(tools(call("add_to_shopping_list", "{\"items\":[\"curd\",\"milk\"]}"))).then(say("Added curd and milk to Shopping."));
        var res = service.handle(me, new AssistantService.Request("add curd milk so the shopping list", "Asia/Kolkata"));
        assertThat(res.status()).isEqualTo(AssistantService.Status.DONE);
        verify(lists).addItemInternal(eq(uid), eq(l.getId()), argThat(a -> a.text().equals("curd")));
        verify(lists).addItemInternal(eq(uid), eq(l.getId()), argThat(a -> a.text().equals("milk")));
        String system = String.valueOf(model.seen.get(0).get(0).get("content"));
        assertThat(system).contains("add_to_shopping_list").contains("so");
    }

    @Test
    void ruleParsedAddWithAndSkipsTheModel_andSplitsItems() {
        stubList("Shopping");
        var res = service.handle(me, new AssistantService.Request("add curd and milk so the shopping list", "Asia/Kolkata"));
        assertThat(res.message()).isEqualTo("Added curd and milk to Shopping.");
        assertThat(model.seen).isEmpty();
    }

    @Test
    void showShoppingListReadsOpenItems() {
        var l = stubList("Shopping");
        when(lists.get(any(), eq(l.getId()))).thenReturn(new ListDtos.ListDetail(null, List.of(
                new ListDtos.ItemView(UUID.randomUUID(), null, "rice", "2 kg", false, null, uid, t0, t0),
                new ListDtos.ItemView(UUID.randomUUID(), null, "milk", null, true, t0, uid, t0, t0)), List.of()));
        model.then(tools(call("show_shopping_list", "{}"))).then(say("You need 2 kg rice."));
        var res = service.handle(me, new AssistantService.Request("what's on my shopping list", "Asia/Kolkata"));
        assertThat(res.status()).isEqualTo(AssistantService.Status.DONE);
        String toolMsg = model.seen.get(1).toString();
        assertThat(toolMsg).contains("2 kg rice").contains("bought");
    }

    @Test
    void itemSplittingAndJoining() {
        assertThat(AssistantTools.splitItems("curd, milk and 2 kg rice")).containsExactly("curd", "milk", "2 kg rice");
        assertThat(AssistantTools.splitItems("some bread.")).containsExactly("bread");
        assertThat(AssistantTools.join(List.of("a", "b", "c"))).isEqualTo("a, b and c");
        assertThat(AssistantService.simpleItems("curd and milk")).isTrue();
        assertThat(AssistantService.simpleItems("curd milk")).isFalse();
        assertThat(AssistantService.simpleItems("2 kg rice")).isTrue();
    }
}
