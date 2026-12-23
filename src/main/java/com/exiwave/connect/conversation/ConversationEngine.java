package com.exiwave.connect.conversation;

import com.exiwave.connect.engine.NodeFailure;
import com.exiwave.connect.engine.NodeHandlers.NodeResult;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.Templates;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.regex.Pattern;

/**
 * Runs a conversation workflow one customer turn at a time. Pure: all I/O goes through {@link Effects}, so the
 * same code drives the console simulator (Milestone 2) and the live business-chat runtime (Milestone 3).
 *
 * <p>A turn walks the graph from the current point until a step needs the customer's answer (menu, buttons,
 * product list, question, confirmation) or the flow ends. The returned {@link State} is what gets persisted
 * between turns; it holds only node outputs and declared variables, never the raw transcript.</p>
 *
 * <p>Replies are ExiWave message bodies (see exiwave-mobile core/crypto/envelope.ts): every interactive reply also
 * carries a numbered plain-text fallback in {@code text}, so clients that don't render the rich kind still work.</p>
 */
public final class ConversationEngine {
    /**
     * Automatic steps between two pauses are bounded by the workflow itself: loops are refused on publish and a chat
     * follows one path, so a turn can visit each step at most once (at most 500 steps, the workflow size cap). The
     * engine enforces exactly that (a step reached twice in one turn = a corrupted definition) plus a wall-clock
     * budget, because the customer is waiting for the reply. The old fixed cap of 60 steps ended valid workflows.
     */
    public static final long DEFAULT_TURN_BUDGET_MS = 30_000;
    public static final int MAX_TURNS = 200;
    public static final int MAX_TEXT = 4096;
    public static final String MAIN_MENU = "__menu";
    private static final int CHOICE_ATTEMPTS = 2;

    /** Everything with side effects or data access. */
    public interface Effects {
        /** Logic and action steps (CONDITION, VALIDATE, TRANSFORM, SWITCH, CALL_API, SEND_EMAIL …). */
        NodeResult run(Node node, NodeType type, Map<String, Object> ctx, Map<String, Object> vars);
        /** Published catalog items (maps as served to the customer), at most {@code limit}. */
        List<Map<String, Object>> catalog(String category, String type, int limit);
        /** One published catalog item, or null. */
        Map<String, Object> catalogItem(String id);
        /** Opens a handoff task; returns its output, e.g. { taskId }. */
        Map<String, Object> handoff(Node node, String title, String priority, Map<String, Object> ctx);
        /** A fresh, unguessable selection token. */
        String token();
        /** The link if it may be shown to the customer (https, allowed link domain), else null. */
        default String link(String url) { return null; }
        /**
         * 23 Dec (workflow audit F1/F2): live chats pause before a step that calls an outside system (Call API, order
         * lookup/update, email, SMS) so the call runs with no database transaction or lock held; the runtime then
         * calls {@link #afterCall}. The simulator and tests run every step inline (false).
         */
        default boolean defer(Node node, NodeType type) { return false; }
    }

    /** CALLING: paused before an outside call ({@code waitingNode}); continued by {@link #afterCall}. */
    public enum Status { WAITING, ENDED, HANDOFF, FAILED, RESTART, CALLING }

    /** Persisted between turns. {@code prompt} is the last interactive reply (re-shown when a menu expired). */
    public record State(Status status, String waitingNode, String token, int attempts, Map<String, Object> input, Map<String, Object> vars,
                        Map<String, Object> nodes, int turns, Map<String, Object> prompt, List<Map<String, Object>> items) {}

    public record Inbound(String text, String choice, String token) {
        public static Inbound text(String t) { return new Inbound(t, null, null); }
        public static Inbound choice(String id, String token) { return new Inbound(null, id, token); }
    }

    /** One step of a turn. {@code ms} = how long an action step took (-1 when not measured); {@code code} = failure code. */
    public record Trace(String nodeId, String type, String port, Object output, String note, long ms, String code) {
        public Trace(String nodeId, String type, String port, Object output, String note) { this(nodeId, type, port, output, note, -1, null); }
    }

    /** Why a turn failed: shown in the run history (the customer only gets a polite message). */
    public record Failure(String code, String nodeId, String message) {}

    public record Turn(List<Map<String, Object>> replies, State state, List<Trace> trace) {}

    private final WorkflowDefinition def;
    private final Effects fx;
    private final Map<String, Object> customer;
    private final Map<String, Object> business;
    // per-turn mutable working set
    private final List<Map<String, Object>> replies = new ArrayList<>();
    private final List<Trace> trace = new ArrayList<>();
    private Map<String, Object> input = new LinkedHashMap<>();
    private Map<String, Object> vars = new LinkedHashMap<>();
    private Map<String, Object> nodes = new LinkedHashMap<>();
    private int steps;
    private final Set<String> seenThisTurn = new HashSet<>();
    private Failure failure;
    private long turnBudgetNanos = DEFAULT_TURN_BUDGET_MS * 1_000_000L;
    private long turnStarted;

    public ConversationEngine(WorkflowDefinition def, Effects fx, Map<String, Object> customer, Map<String, Object> business) {
        this.def = def;
        this.fx = fx;
        this.customer = customer == null ? Map.of() : customer;
        this.business = business == null ? Map.of() : business;
    }

    /** Wall-clock budget for the automatic steps of one turn (the customer is waiting). */
    public ConversationEngine turnBudget(java.time.Duration d) {
        if (d != null && !d.isNegative() && !d.isZero()) turnBudgetNanos = d.toNanos();
        return this;
    }

    /** Why the last turn failed, or null. */
    public Failure failure() { return failure; }

    // ------------------------------------------------------------------ entry points

    /** First turn: the trigger matched; {@code triggerInput} becomes {{input.*}}. */
    public Turn start(Map<String, Object> triggerInput) {
        reset();
        Node trigger = def.trigger();
        if (trigger == null) { failure = new Failure("NO_TRIGGER", null, "The workflow has no trigger."); return end(Status.FAILED, "This workflow has no trigger."); }
        input = triggerInput == null ? new LinkedHashMap<>() : new LinkedHashMap<>(triggerInput);
        nodes.put(trigger.id(), Map.of("output", input));
        trace.add(new Trace(trigger.id(), trigger.type(), "out", input, null));
        return walk(next(trigger.id(), "out"), 0);
    }

    /** Next turn: the customer answered the step the conversation is waiting on. */
    public Turn resume(State st, Inbound in) {
        reset();
        if (st == null || st.status() != Status.WAITING) return new Turn(List.of(), st, List.of());
        input = new LinkedHashMap<>(st.input() == null ? Map.of() : st.input());
        vars = new LinkedHashMap<>(st.vars() == null ? Map.of() : st.vars());
        nodes = new LinkedHashMap<>(st.nodes() == null ? Map.of() : st.nodes());
        int turns = st.turns() + 1;
        if (turns > MAX_TURNS) return end(Status.ENDED, "This conversation has gone on for a long time. Say Hi to start again.");
        if (MAIN_MENU.equals(in.choice())) return new Turn(List.of(), withStatus(st, Status.RESTART), List.of());
        Node wait = def.node(st.waitingNode());
        NodeType t = wait == null ? null : NodeType.parse(wait.type()).orElse(null);
        if (t == null) { failure = new Failure("WAITING_STEP_GONE", st.waitingNode(), "The step this chat was waiting on no longer exists in its workflow version."); return end(Status.FAILED, "This conversation was updated. Say Hi to start again."); }

        // A tap on an older menu: show the current one again instead of acting on stale options.
        if (in.choice() != null && in.token() != null && !in.token().equals(st.token())) {
            Map<String, Object> again = reissue(st.prompt());
            replies.add(textBody("That menu has expired — here are the current options."));
            replies.add(again);
            trace.add(new Trace(wait.id(), wait.type(), null, null, "stale selection"));
            return new Turn(replies, new State(Status.WAITING, wait.id(), tokenOf(again, st.token()), st.attempts(),
                    input, vars, nodes, turns, again, st.items()), trace);
        }

        Answer a = answer(wait, t, st, in);
        if (a.port == null) { // not understood: ask again, or give up after the allowed attempts
            int attempts = st.attempts() + 1;
            int allowed = t == NodeType.USER_INPUT ? clamp(intOf(wait.cfg().get("attempts"), 2), 1, 3) : CHOICE_ATTEMPTS;
            if (attempts < allowed) {
                Map<String, Object> again = reissue(st.prompt());
                replies.add(textBody(a.hint));
                replies.add(again);
                trace.add(new Trace(wait.id(), wait.type(), null, null, "not understood (" + attempts + "/" + allowed + ")"));
                return new Turn(replies, new State(Status.WAITING, wait.id(), tokenOf(again, st.token()),
                        attempts, input, vars, nodes, turns, again, st.items()), trace);
            }
            String giveUp = t == NodeType.USER_INPUT ? "invalid" : "other";
            nodes.put(wait.id(), Map.of("output", Map.of("understood", false)));
            trace.add(new Trace(wait.id(), wait.type(), giveUp, null, "gave up after " + allowed + " attempts"));
            List<Edge> e = next(wait.id(), giveUp);
            if (e.isEmpty()) { replies.add(textBody(a.hint)); return endWith(turns, Status.ENDED, true); }
            return walk(e, turns);
        }
        nodes.put(wait.id(), Map.of("output", a.output));
        trace.add(new Trace(wait.id(), wait.type(), a.port, a.output, null));
        return walk(next(wait.id(), a.port), turns);
    }

    // ------------------------------------------------------------------ graph walk

    /** The placeholders context a paused turn's outside call is run with. */
    public Map<String, Object> contextOf(State st) {
        input = new LinkedHashMap<>(st.input() == null ? Map.of() : st.input());
        vars = new LinkedHashMap<>(st.vars() == null ? Map.of() : st.vars());
        nodes = new LinkedHashMap<>(st.nodes() == null ? Map.of() : st.nodes());
        return ctx();
    }

    /** Continues a turn paused before an outside call ({@link Status#CALLING}) with the call's result or failure. */
    public Turn afterCall(State st, NodeResult r, NodeFailure f, long ms) {
        reset();
        if (st == null || st.status() != Status.CALLING) return new Turn(List.of(), st, List.of());
        contextOf(st);
        int turns = st.turns();
        Node n = def.node(st.waitingNode());
        if (n == null) { failure = new Failure("WAITING_STEP_GONE", st.waitingNode(), "The step this chat was calling no longer exists in its workflow version."); return end(Status.FAILED, "Sorry, something went wrong. Please try again later."); }
        seenThisTurn.add(n.id());
        Deque<String> queue = new ArrayDeque<>();
        Turn stop = result(n, r, f, ms, queue);
        return stop != null ? stop : walkQueue(queue, turns);
    }

    private Turn walk(List<Edge> start, int turns) {
        Deque<String> queue = new ArrayDeque<>();
        start.forEach(e -> queue.add(e.target()));
        return walkQueue(queue, turns);
    }

    private Turn walkQueue(Deque<String> queue, int turns) {
        while (!queue.isEmpty()) {
            String nextId = queue.poll();
            ++steps;
            if (!seenThisTurn.add(nextId) || steps > def.nodes().size() + 1)
                return fail("STEP_LOOP", nextId, "Step \"" + labelOf(nextId) + "\" was reached twice while answering one message. Publish the workflow again so it is re-checked.");
            if (System.nanoTime() - turnStarted > turnBudgetNanos)
                return fail("TURN_TIME_BUDGET", nextId, "The automatic steps after the customer's message took longer than "
                        + (turnBudgetNanos / 1_000_000_000L) + " s, so the chat stopped before \"" + labelOf(nextId) + "\". Check slow Call API or order steps.");
            Node n = def.node(nextId);
            NodeType t = n == null ? null : NodeType.parse(n.type()).orElse(null);
            if (t == null) continue;
            Map<String, Object> ctx = ctx();
            switch (t) {
                case SEND_TEXT -> {
                    String text = cut(Templates.interpolate(str(n.cfg().get("text")), ctx));
                    if (!text.isBlank()) replies.add(textBody(text));
                    out(n, "out", Map.of("text", text), queue);
                }
                case SERVICE_MENU, BUTTON_MENU, CONFIRMATION -> {
                    Map<String, Object> prompt = choicePrompt(n, t, ctx);
                    return waitOn(n, prompt, null, turns);
                }
                case PRODUCT_LIST -> {
                    Map<String, Object> c = n.cfg();
                    String type = c.get("itemType") == null ? "PRODUCT" : str(c.get("itemType"));
                    List<Map<String, Object>> items = fx.catalog(blankToNull(Templates.str(c.get("category"), ctx)), type, clamp(intOf(c.get("limit"), 10), 1, 10));
                    if (items.isEmpty()) {
                        replies.add(textBody("Sorry, there is nothing to show here right now."));
                        out(n, "other", Map.of("items", List.of()), queue);
                        continue;
                    }
                    return waitOn(n, productsPrompt(n, items, ctx), items, turns);
                }
                case PRODUCT_DETAILS -> {
                    Object idT = n.cfg().get("itemId");
                    String id = Templates.str(idT == null || str(idT).isBlank() ? "{{vars.selectedItem.id}}" : idT, ctx);
                    Map<String, Object> item = id == null || id.isBlank() ? null : fx.catalogItem(id);
                    if (item == null) { replies.add(textBody("Sorry, this item is no longer available.")); out(n, "out", Map.of("item", Map.of()), queue); continue; }
                    replies.add(cardBody(item, Boolean.TRUE.equals(bool(n.cfg().get("showLink")))));
                    out(n, "out", Map.of("item", item), queue);
                }
                case CHECKOUT_LINK -> {
                    String url = fx.link(Templates.interpolateUrl(str(n.cfg().get("url")).trim(), ctx));
                    if (url == null) {
                        replies.add(textBody("Sorry, checkout isn't available right now. Please try again later."));
                        out(n, "out", Map.of("url", ""), queue);
                        continue;
                    }
                    String title = cut(Templates.interpolate(str(n.cfg().get("buttonText")), ctx));
                    String text = cut(Templates.interpolate(str(n.cfg().get("text")), ctx));
                    String host = java.net.URI.create(url).getHost();
                    Map<String, Object> card = new LinkedHashMap<>();
                    card.put("id", "checkout");
                    card.put("name", title.isBlank() ? "Ready to check out" : title);
                    card.put("description", (text.isBlank() ? "" : text + "\n") + "You'll complete your order and payment on " + host + ". We never ask for card details or passwords in chat.");
                    card.put("url", url);
                    replies.add(body("bcard", card.get("name") + "\n" + card.get("description") + "\n" + url, card));
                    out(n, "out", Map.of("url", url), queue);
                }
                case SEND_MEDIA -> {   // 23 Dec (workflow audit F7): a photo card, with an optional file/video button
                    Map<String, Object> c = n.cfg();
                    Map<String, Object> card = new LinkedHashMap<>();
                    String title = cut(Templates.interpolate(str(c.get("title")), ctx));
                    String caption = cut(Templates.interpolate(str(c.get("caption")), ctx));
                    String img = str(c.get("imageUrl")).trim();
                    String link = str(c.get("link")).isBlank() ? null : fx.link(Templates.interpolateUrl(str(c.get("link")).trim(), ctx));
                    card.put("id", "media-" + n.id());
                    card.put("name", title.isBlank() ? "Photo" : title);
                    if (!caption.isBlank()) card.put("description", caption);
                    if (img.matches("https?://\\S+/public/catalog/images/[0-9a-f-]{36}")) card.put("imageUrl", img);   // ExiWave-hosted photos only (the app checks its own server too)
                    if (link != null) card.put("url", link);
                    replies.add(body("bcard", card.get("name") + (caption.isBlank() ? "" : "\n" + caption) + (link == null ? "" : "\n" + link), card));
                    out(n, "out", Map.of("sent", true), queue);
                }
                case USER_INPUT -> {
                    String q = cut(Templates.interpolate(str(n.cfg().get("prompt")), ctx));
                    return waitOn(n, textBody(q.isBlank() ? "Please type your answer." : q), null, turns);
                }
                case HANDOFF -> {
                    String msg = Templates.interpolate(str(n.cfg().get("message")), ctx);
                    replies.add(textBody(msg.isBlank() ? "Thanks — a member of our team will reply here soon." : cut(msg)));
                    String title = Templates.interpolate(str(n.cfg().get("title")), ctx);
                    Map<String, Object> res = fx.handoff(n, title.isBlank() ? "Chat handoff" : title, n.cfg().get("priority") == null ? "NORMAL" : str(n.cfg().get("priority")), ctx);
                    trace.add(new Trace(n.id(), n.type(), "out", res, null));
                    nodes.put(n.id(), Map.of("output", res));
                    List<Edge> rest = next(n.id(), "out");
                    if (!rest.isEmpty()) { rest.forEach(e -> queue.add(e.target())); continue; }
                    return endWith(turns, Status.HANDOFF, false);
                }
                case END_CONVERSATION -> {
                    String text = cut(Templates.interpolate(str(n.cfg().get("text")), ctx));
                    trace.add(new Trace(n.id(), n.type(), null, null, null));
                    if (Boolean.TRUE.equals(bool(n.cfg().get("offerMenu")))) replies.add(menuButton(text.isBlank() ? "Anything else?" : text));
                    else if (!text.isBlank()) replies.add(textBody(text));
                    return endWith(turns, Status.ENDED, false);
                }
                case FALLBACK -> {
                    String text = cut(Templates.interpolate(str(n.cfg().get("text")), ctx));
                    trace.add(new Trace(n.id(), n.type(), null, null, null));
                    replies.add(menuButton(text.isBlank() ? "Sorry, I didn't understand that." : text));
                    return endWith(turns, Status.ENDED, false);
                }
                default -> {
                    if (t.isTrigger()) continue;
                    // pause here; the runtime makes the call outside its transaction and continues with afterCall
                    if (queue.isEmpty() && fx.defer(n, t))
                        return new Turn(replies, new State(Status.CALLING, n.id(), null, 0, input, vars, nodes, turns, null, null), trace);
                    NodeResult r = null;
                    NodeFailure f = null;
                    long t0 = System.nanoTime();
                    try { r = fx.run(n, t, ctx, vars); } catch (NodeFailure x) { f = x; }
                    Turn stop = result(n, r, f, (System.nanoTime() - t0) / 1_000_000L, queue);
                    if (stop != null) return stop;
                }
            }
        }
        return endWith(turns, Status.ENDED, false);
    }

    /** Records an action step's result (or failure) and queues the next step; returns a Turn when the chat must stop. */
    private Turn result(Node n, NodeResult r, NodeFailure f, long ms, Deque<String> queue) {
        if (f != null) {
            trace.add(new Trace(n.id(), n.type(), "error", Map.of("code", f.code(), "message", f.getMessage()), "failed", ms, f.code()));
            nodes.put(n.id(), Map.of("output", Map.of("error", f.getMessage(), "code", f.code())));
            List<Edge> err = next(n.id(), "error");
            if (!err.isEmpty()) { err.forEach(e -> queue.add(e.target())); return null; }
            return fail(f.code(), n.id(), "Step \"" + labelOf(n.id()) + "\" failed: " + f.getMessage() + " (no error branch is connected).");
        }
        nodes.put(n.id(), Map.of("output", r.output() == null ? Map.of() : r.output()));
        trace.add(new Trace(n.id(), n.type(), r.port(), r.output(), null, ms, null));
        // 23 Dec (workflow audit F7): a payment link reaches the customer as a Pay button (the link came from the provider)
        if ("PAYMENT_LINK".equals(n.type()) && "out".equals(r.port()) && r.output() instanceof Map<?, ?> o && str(o.get("url")).startsWith("https://")) {
            Map<String, Object> card = new LinkedHashMap<>();
            card.put("id", "pay-" + n.id());
            card.put("name", "Pay " + str(o.get("amount")));
            String what = str(o.get("description"));
            card.put("description", (what.isBlank() ? "" : what + "\n") + "You'll pay securely on Razorpay. We never ask for card details or passwords in chat.");
            card.put("url", str(o.get("url")));
            replies.add(body("bcard", card.get("name") + "\n" + card.get("description") + "\n" + card.get("url"), card));
        }
        next(n.id(), r.port()).forEach(e -> queue.add(e.target()));
        return null;
    }

    private void out(Node n, String port, Object output, Deque<String> queue) {
        nodes.put(n.id(), Map.of("output", output == null ? Map.of() : output));
        trace.add(new Trace(n.id(), n.type(), port, output, null));
        next(n.id(), port).forEach(e -> queue.add(e.target()));
    }

    private Turn waitOn(Node n, Map<String, Object> prompt, List<Map<String, Object>> items, int turns) {
        replies.add(prompt);
        String token = tokenOf(prompt, null);
        trace.add(new Trace(n.id(), n.type(), null, null, "waiting for the customer"));
        return new Turn(replies, new State(Status.WAITING, n.id(), token, 0, input, vars, nodes, turns, prompt, items), trace);
    }

    private Turn endWith(int turns, Status status, boolean quiet) {
        return new Turn(replies, new State(status, null, null, 0, input, vars, nodes, turns, null, null), trace);
    }

    private Turn fail(String code, String nodeId, String message) {
        failure = new Failure(code, nodeId, message);
        return end(Status.FAILED, "Sorry, something went wrong. Please try again later.");
    }

    private String labelOf(String nodeId) {
        Node n = nodeId == null ? null : def.node(nodeId);
        if (n == null) return String.valueOf(nodeId);
        return n.label() == null || n.label().isBlank() ? n.type() : n.label();
    }

    private Turn end(Status status, String message) {
        replies.add(textBody(message));
        return new Turn(replies, new State(status, null, null, 0, input, vars, nodes, 0, null, null), trace);
    }

    private List<Edge> next(String nodeId, String port) {
        List<Edge> out = new ArrayList<>();
        for (Edge e : def.edges()) if (e.source().equals(nodeId) && e.port().equals(port)) { out.add(e); break; } // one path per port in chats
        return out;
    }

    // ------------------------------------------------------------------ answers

    private record Answer(String port, Object output, String hint) {}

    private Answer answer(Node wait, NodeType t, State st, Inbound in) {
        String typed = in.text() == null ? null : in.text().trim();
        switch (t) {
            case SERVICE_MENU, BUTTON_MENU -> {
                List<Map<String, Object>> opts = options(wait.cfg().get(t == NodeType.SERVICE_MENU ? "options" : "buttons"));
                Map<String, Object> hit = pick(opts, in.choice(), typed);
                return hit == null ? new Answer(null, null, "Please choose one of the options below.")
                        : new Answer(String.valueOf(hit.get("id")), Map.of("choice", Map.of("id", hit.get("id"), "label", hit.get("label"))), null);
            }
            case CONFIRMATION -> {
                String c = in.choice() != null ? in.choice() : yesNo(typed);
                if ("yes".equals(c) || "no".equals(c)) return new Answer(c, Map.of("confirmed", "yes".equals(c)), null);
                return new Answer(null, null, "Please reply Yes or No.");
            }
            case PRODUCT_LIST -> {
                List<Map<String, Object>> items = st.items() == null ? List.of() : st.items();
                Map<String, Object> hit = null;
                if (in.choice() != null) hit = items.stream().filter(i -> in.choice().equals(String.valueOf(i.get("id")))).findFirst().orElse(null);
                else if (typed != null) {
                    Integer num = intOf(typed, -1);
                    if (num != null && num >= 1 && num <= items.size()) hit = items.get(num - 1);
                    else hit = items.stream().filter(i -> TriggerMatcher.normalize(String.valueOf(i.get("name"))).equals(TriggerMatcher.normalize(typed))).findFirst().orElse(null);
                }
                if (hit == null) return new Answer(null, null, "Please pick one of the items below.");
                vars.put("selectedItem", hit);
                return new Answer("selected", Map.of("selected", hit), null);
            }
            case USER_INPUT -> {
                String v = typed != null ? typed : in.choice();
                String type = wait.cfg().get("inputType") == null ? "TEXT" : str(wait.cfg().get("inputType"));
                String err = checkInput(v, type, wait.cfg().get("pattern"));
                if (err != null) return new Answer(null, null, err);
                Object value = normalizeInput(v, type);
                String var = str(wait.cfg().get("variable"));
                if (!var.isBlank()) vars.put(var, value);
                return new Answer("out", Map.of("value", value), null);
            }
            default -> { return new Answer(null, null, "Please try again."); }
        }
    }

    private static Map<String, Object> pick(List<Map<String, Object>> opts, String choice, String typed) {
        if (choice != null) return opts.stream().filter(o -> choice.equals(String.valueOf(o.get("id")))).findFirst().orElse(null);
        if (typed == null || typed.isBlank()) return null;
        Integer num = intOf(typed.replaceAll("[.)\\s]+$", ""), -1);
        if (num != null && num >= 1 && num <= opts.size()) return opts.get(num - 1);
        String t = TriggerMatcher.normalize(typed);
        for (Map<String, Object> o : opts) if (TriggerMatcher.normalize(String.valueOf(o.get("label"))).equals(t) || String.valueOf(o.get("id")).equals(t)) return o;
        return null;
    }

    private static String yesNo(String typed) {
        String t = TriggerMatcher.normalize(typed);
        if (Set.of("yes", "y", "yeah", "yep", "ok", "okay", "sure", "confirm", "haan", "ha", "avunu", "aam", "1").contains(t)) return "yes";
        if (Set.of("no", "n", "nope", "cancel", "nahi", "ledu", "illai", "2").contains(t)) return "no";
        return null;
    }

    private static final Pattern EMAIL = Pattern.compile("[^@\\s]{1,64}@[^@\\s]{1,255}\\.[A-Za-z]{2,}");
    private static final Pattern PHONE = Pattern.compile("\\+?[0-9][0-9 -]{6,18}[0-9]");

    static String checkInput(String v, String type, Object pattern) {
        if (v == null || v.isBlank()) return "Please type your answer.";
        if (v.length() > 500) return "That answer is too long (500 characters max).";
        switch (type) {
            case "NUMBER" -> { if (!v.trim().matches("-?[0-9]{1,15}([.,][0-9]{1,6})?")) return "Please send a number."; }
            case "EMAIL" -> { if (!EMAIL.matcher(v.trim()).matches()) return "Please send a valid email address."; }
            case "PHONE" -> { if (!PHONE.matcher(v.trim()).matches()) return "Please send a valid phone number."; }
            case "DATE" -> { if (parseDate(v.trim()) == null) return "Please send a date like 25/12/2026."; }
            default -> { }
        }
        if (pattern != null && !String.valueOf(pattern).isBlank()) {
            try {
                if (!Pattern.compile(String.valueOf(pattern)).matcher(new BoundedChars(v.trim(), 50_000)).matches()) return "That doesn't look right. Please check and try again.";
            } catch (RuntimeException e) { return "That doesn't look right. Please check and try again."; }
        }
        return null;
    }

    private static Object normalizeInput(String v, String type) {
        String t = v.trim();
        return switch (type) {
            case "NUMBER" -> t.replace(',', '.');
            case "PHONE" -> t.replaceAll("[ -]", "");
            case "DATE" -> parseDate(t).toString();
            default -> t;
        };
    }

    private static LocalDate parseDate(String s) {
        for (String f : List.of("d/M/uuuu", "d-M-uuuu", "d.M.uuuu", "uuuu-MM-dd", "d MMM uuuu", "d MMMM uuuu")) {
            try { return LocalDate.parse(s, DateTimeFormatter.ofPattern(f, Locale.ENGLISH)); } catch (DateTimeParseException ignored) { }
        }
        return null;
    }

    // ------------------------------------------------------------------ message bodies

    private Map<String, Object> choicePrompt(Node n, NodeType t, Map<String, Object> ctx) {
        String token = fx.token();
        if (t == NodeType.SERVICE_MENU) {
            String title = cut(Templates.interpolate(str(n.cfg().get("title")), ctx));
            List<Map<String, Object>> items = new ArrayList<>();
            StringBuilder fallback = new StringBuilder(title).append("\n");
            int i = 1;
            for (Map<String, Object> o : options(n.cfg().get("options"))) {
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("id", o.get("id"));
                item.put("label", Templates.interpolate(str(o.get("label")), ctx));
                if (o.get("description") != null && !str(o.get("description")).isBlank()) item.put("description", Templates.interpolate(str(o.get("description")), ctx));
                items.add(item);
                fallback.append("\n").append(i++).append(". ").append(item.get("label"));
            }
            fallback.append("\n\nReply with a number.");
            return body("bmenu", fallback.toString(), Map.of("title", title, "items", items, "token", token));
        }
        String text = cut(Templates.interpolate(str(n.cfg().get(t == NodeType.CONFIRMATION ? "text" : "text")), ctx));
        List<Map<String, Object>> buttons = new ArrayList<>();
        if (t == NodeType.CONFIRMATION) { buttons.add(Map.of("id", "yes", "label", "Yes")); buttons.add(Map.of("id", "no", "label", "No")); }
        else for (Map<String, Object> o : options(n.cfg().get("buttons"))) buttons.add(Map.of("id", o.get("id"), "label", Templates.interpolate(str(o.get("label")), ctx)));
        StringBuilder fallback = new StringBuilder(text).append("\n");
        for (int i = 0; i < buttons.size(); i++) fallback.append("\n").append(i + 1).append(". ").append(buttons.get(i).get("label"));
        return body("bbuttons", fallback.toString(), Map.of("text", text, "buttons", buttons, "token", token));
    }

    private Map<String, Object> productsPrompt(Node n, List<Map<String, Object>> items, Map<String, Object> ctx) {
        String title = cut(Templates.interpolate(str(n.cfg().get("title")), ctx));
        if (title.isBlank()) title = "Here's what we have:";
        StringBuilder fallback = new StringBuilder(title).append("\n");
        for (int i = 0; i < items.size(); i++) fallback.append("\n").append(i + 1).append(". ").append(items.get(i).get("name")).append(priceSuffix(items.get(i)));
        fallback.append("\n\nReply with a number to see details.");
        return body("bproducts", fallback.toString(), Map.of("title", title, "items", items, "token", fx.token()));
    }

    private Map<String, Object> cardBody(Map<String, Object> item, boolean link) {
        Map<String, Object> card = new LinkedHashMap<>(item);
        if (!link) card.remove("url");
        StringBuilder text = new StringBuilder(String.valueOf(item.get("name"))).append(priceSuffix(item));
        if (item.get("description") != null && !str(item.get("description")).isBlank()) text.append("\n").append(item.get("description"));
        if ("OUT_OF_STOCK".equals(item.get("availability"))) text.append("\nCurrently out of stock.");
        if (link && card.get("url") != null) text.append("\n").append(card.get("url"));
        return body("bcard", text.toString(), card);
    }

    private Map<String, Object> menuButton(String text) {
        return body("bbuttons", text, Map.of("text", text, "buttons", List.of(Map.of("id", MAIN_MENU, "label", "Main menu")), "token", fx.token()));
    }

    /** Same prompt with a fresh token (the previous one is no longer accepted). */
    private Map<String, Object> reissue(Map<String, Object> prompt) {
        if (prompt == null) return textBody("Please reply to continue.");
        String k = kindKey(prompt);
        if (!(prompt.get(k) instanceof Map<?, ?> inner) || inner.get("token") == null) return prompt;
        Map<String, Object> copy = new LinkedHashMap<>();
        inner.forEach((a, b) -> copy.put(String.valueOf(a), b));
        copy.put("token", fx.token());
        return body(k, String.valueOf(prompt.get("text")), copy);
    }

    static Map<String, Object> textBody(String text) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("text", text);
        return b;
    }

    private static Map<String, Object> body(String kind, String text, Map<String, Object> payload) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("kind", kind);
        b.put("text", cut(text));
        b.put(kind, payload);
        return b;
    }

    static String tokenOf(Map<String, Object> body, String dflt) {
        Object k = body == null ? null : body.get(kindKey(body));
        return k instanceof Map<?, ?> m && m.get("token") != null ? String.valueOf(m.get("token")) : dflt;
    }

    private static String kindKey(Map<String, Object> body) { return body == null || body.get("kind") == null ? "text" : String.valueOf(body.get("kind")); }

    private static String priceSuffix(Map<String, Object> item) {
        Object p = item.get("price");
        return p == null ? "" : " — " + item.getOrDefault("currency", "") + " " + p;
    }

    // ------------------------------------------------------------------ helpers

    private Map<String, Object> ctx() {
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("input", input);
        c.put("vars", vars);
        c.put("nodes", nodes);
        c.put("customer", customer);
        c.put("business", business);
        return c;
    }

    private void reset() { replies.clear(); trace.clear(); steps = 0; seenThisTurn.clear(); failure = null; turnStarted = System.nanoTime(); }

    private static State withStatus(State s, Status status) {
        return new State(status, s.waitingNode(), s.token(), s.attempts(), s.input(), s.vars(), s.nodes(), s.turns(), s.prompt(), s.items());
    }

    @SuppressWarnings("unchecked")
    static List<Map<String, Object>> options(Object o) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (o instanceof List<?> l) for (Object x : l) if (x instanceof Map<?, ?> m) out.add((Map<String, Object>) m);
        return out;
    }

    static String str(Object o) { return o == null ? "" : String.valueOf(o); }
    static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }
    static Boolean bool(Object o) { return o instanceof Boolean b ? b : o != null && "true".equalsIgnoreCase(String.valueOf(o)); }
    static String cut(String s) { return s == null ? "" : s.length() <= MAX_TEXT ? s : s.substring(0, MAX_TEXT); }
    static int clamp(Integer v, int lo, int hi) { return v == null ? hi : Math.max(lo, Math.min(hi, v)); }

    static Integer intOf(Object v, Integer dflt) {
        if (v instanceof Number n) return n.intValue();
        if (v != null && String.valueOf(v).trim().matches("-?\\d{1,6}")) return Integer.valueOf(String.valueOf(v).trim());
        return dflt;
    }

    /** CharSequence with a read budget: stops catastrophic-backtracking regexes from authors (ReDoS). */
    private static final class BoundedChars implements CharSequence {
        private final String s; private final int[] budget;
        BoundedChars(String s, int budget) { this(s, new int[]{budget}); }
        private BoundedChars(String s, int[] budget) { this.s = s; this.budget = budget; }
        @Override public int length() { return s.length(); }
        @Override public char charAt(int i) { if (--budget[0] < 0) throw new IllegalStateException("pattern too expensive"); return s.charAt(i); }
        @Override public CharSequence subSequence(int a, int b) { return new BoundedChars(s.substring(a, b), budget); }
        @Override public String toString() { return s; }
    }
}
