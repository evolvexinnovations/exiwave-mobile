package com.exiwave.connect.ai;

import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.domain.Workflow;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import com.exiwave.connect.workflow.WorkflowService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.regex.Pattern;

/**
 * 23 Dec (owner: "for real users who build the workflow, who will help them?"): "Review my chat". Walks every path a
 * customer can take through a chat workflow and points out what makes customers drop off, in plain words, with the
 * step to open and how to fix it. Rules only (no AI, nothing leaves the server), so it works for every org and is
 * instant. The validator says whether a workflow CAN run; this says whether it works well for customers.
 *
 * <p>Checks (each finding names the step):
 * <ul>
 *   <li>RESTARTS_QUESTIONS — a goodbye offers "Main menu", but the chat starts by asking questions, so the customer
 *       must answer them all again (seen on the Evolve X lead chat: Not now → Main menu → name again).</li>
 *   <li>DECLINE_DEAD_END — a "Not now / No / Later" button ends the chat with nothing else to look at.</li>
 *   <li>NO_PRIVACY_NOTE — the chat asks for a phone number or email but never says how they will be used.</li>
 *   <li>LEAD_NOT_NOTIFIED — a lead/request is saved but nobody is told (no notification, email or SMS after it).</li>
 *   <li>MANY_QUESTIONS_FIRST — four or more questions before the customer sees anything useful.</li>
 *   <li>LONG_MESSAGE — a message longer than a phone screen.</li>
 *   <li>NO_QUESTION — a message with buttons that doesn't ask anything, so customers don't know to tap.</li>
 *   <li>UNHANDLED_REPLY — what happens when the customer types something unexpected isn't set.</li>
 *   <li>NO_GOODBYE — a path that just stops after an action, with no closing message.</li>
 * </ul>
 */
@Service
public class ChatReviewer {
    public enum Level { PROBLEM, SUGGESTION }
    public record Finding(String code, Level level, String nodeId, String step, String title, String detail, String fix) {}
    public record Review(int paths, int endings, int questions, List<Finding> findings, String summary) {}

    static final int LONG_TEXT = 650;
    static final int MAX_PATHS = 2000;
    private static final Pattern DECLINE = Pattern.compile("(?i)\\b(not now|no thanks|no, thanks|later|maybe later|skip|not interested|nope)\\b|^no\\b");
    private static final Pattern PRIVACY = Pattern.compile("(?i)privacy|only (use|to)|use your (details|data|number|email)|never share|won't share|will not share|data is safe|consent");
    private static final Pattern LINK = Pattern.compile("(?i)https?://|www\\.|\\.(com|org|in|net|io)\\b");
    private static final Set<NodeType> WAITS = EnumSet.of(NodeType.SERVICE_MENU, NodeType.BUTTON_MENU, NodeType.PRODUCT_LIST, NodeType.USER_INPUT, NodeType.CONFIRMATION);
    private static final Set<NodeType> MENUS = EnumSet.of(NodeType.SERVICE_MENU, NodeType.BUTTON_MENU, NodeType.PRODUCT_LIST, NodeType.PRODUCT_DETAILS);
    private static final Set<NodeType> SAVES = EnumSet.of(NodeType.CREATE_REVIEW_TASK, NodeType.CREATE_SUPPORT_TICKET, NodeType.UPDATE_RECORD);
    private static final Set<NodeType> TELLS = EnumSet.of(NodeType.SEND_NOTIFICATION, NodeType.SEND_EMAIL, NodeType.SEND_SMS, NodeType.HANDOFF);
    private static final Set<NodeType> ENDINGS = EnumSet.of(NodeType.END_CONVERSATION, NodeType.FALLBACK, NodeType.HANDOFF);
    private static final Set<NodeType> SAYS = EnumSet.of(NodeType.SEND_TEXT, NodeType.SEND_MEDIA, NodeType.SERVICE_MENU, NodeType.BUTTON_MENU,
            NodeType.PRODUCT_LIST, NodeType.PRODUCT_DETAILS, NodeType.CHECKOUT_LINK, NodeType.PAYMENT_LINK);

    private final ConnectAccess access;
    private final WorkflowService workflows;

    public ChatReviewer(ConnectAccess access, WorkflowService workflows) { this.access = access; this.workflows = workflows; }

    @Transactional(readOnly = true)
    public Review review(AuthenticatedUser me, UUID orgId, UUID workflowId) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        Workflow w = workflows.load(ctx, workflowId);
        return review(WorkflowService.definition(w.getDraftDefinition()));
    }

    // ------------------------------------------------------------------ the checks (pure; package-private for tests)

    static Review review(WorkflowDefinition def) {
        Graph g = new Graph(def);
        Node trigger = def.trigger();
        List<Finding> out = new ArrayList<>();
        if (trigger == null || NodeType.parse(trigger.type()).map(t -> !t.isConversationTrigger()).orElse(true)) {
            return new Review(0, 0, 0, List.of(), "Review is for chat workflows (ones that start when a customer says Hi, sends a word or picks from your catalog).");
        }

        // Every path a customer can take (the builder refuses loops, so this ends). Each path is a list of [node, port].
        List<List<String[]>> paths = new ArrayList<>();
        walk(g, trigger.id(), new ArrayList<>(), new HashSet<>(), paths);
        int endings = (int) paths.stream().filter(p -> !p.isEmpty() && g.type(p.get(p.size() - 1)[0]).map(ENDINGS::contains).orElse(false)).count();

        // Questions asked before the customer first sees a menu or useful message other than the greeting.
        List<Node> firstQuestions = questionsBeforeFirstMenu(g, trigger.id());
        int questions = (int) def.nodes().stream().filter(n -> g.is(n, NodeType.USER_INPUT)).count();

        // RESTARTS_QUESTIONS
        if (!firstQuestions.isEmpty()) {
            for (Node n : def.nodes()) {
                if (g.is(n, NodeType.END_CONVERSATION) && truthy(n.cfg().get("offerMenu"))) {
                    out.add(new Finding("RESTARTS_QUESTIONS", Level.PROBLEM, n.id(), name(n),
                            "\"Main menu\" makes the customer answer your questions again",
                            "This goodbye shows a Main menu button. Main menu starts the chat from the beginning, so the customer has to answer "
                                    + firstQuestions.size() + (firstQuestions.size() == 1 ? " question" : " questions") + " again (" + names(firstQuestions) + ").",
                            "Turn off \"Offer a Main menu button\" on this step, and use the goodbye to tell them what else you offer, with links."));
                }
            }
        }

        // DECLINE_DEAD_END
        for (Node n : def.nodes()) {
            NodeType t = g.type(n).orElse(null);
            if (t != NodeType.BUTTON_MENU && t != NodeType.SERVICE_MENU) continue;
            for (Map<String, Object> opt : options(n.cfg().get(t == NodeType.BUTTON_MENU ? "buttons" : "options"))) {
                String label = String.valueOf(opt.getOrDefault("label", ""));
                if (!DECLINE.matcher(label.trim()).find()) continue;
                Node end = firstSaying(g, String.valueOf(opt.get("id")), n.id());
                if (end == null) continue;
                NodeType et = g.type(end).orElse(null);
                String text = text(end);
                if (ENDINGS.contains(et) && et != NodeType.HANDOFF && !LINK.matcher(text).find()) {
                    out.add(new Finding("DECLINE_DEAD_END", Level.PROBLEM, n.id(), name(n),
                            "\"" + label + "\" ends the chat with nothing else to look at",
                            "A customer who taps \"" + label + "\" gets a goodbye and leaves. They were still interested enough to be here.",
                            "In the goodbye (\"" + name(end) + "\"), show your other products or services with a link to each, so they can look at something else."));
                }
            }
        }

        // NO_PRIVACY_NOTE
        List<Node> personal = def.nodes().stream().filter(n -> g.is(n, NodeType.USER_INPUT) && personal(n)).toList();
        if (!personal.isEmpty()) {
            boolean said = def.nodes().stream().anyMatch(n -> PRIVACY.matcher(text(n)).find());
            if (!said) out.add(new Finding("NO_PRIVACY_NOTE", Level.SUGGESTION, personal.get(0).id(), name(personal.get(0)),
                    "Say how you'll use their phone number or email",
                    "The chat asks for personal details but never says what they're for. People share more easily when they know, and India's DPDP Act expects you to tell them.",
                    "Add one line to your welcome, e.g. \"🔒 We use your details only to contact you about our products.\""));
        }

        // LEAD_NOT_NOTIFIED
        for (Node n : def.nodes()) {
            if (!g.type(n).map(SAVES::contains).orElse(false)) continue;
            if ("LOW".equalsIgnoreCase(String.valueOf(n.cfg().get("priority")))) continue;   // a quiet follow-up list on purpose
            if (!reaches(g, n.id(), x -> g.type(x).map(TELLS::contains).orElse(false), new HashSet<>())) {
                out.add(new Finding("LEAD_NOT_NOTIFIED", Level.SUGGESTION, n.id(), name(n),
                        "Nobody is told when this is saved",
                        "\"" + name(n) + "\" is saved, but no notification, email or SMS follows it. You'll only see it if you open Approvals.",
                        "Add a Send Notification step after it (to you or your team), so you can reply while the customer is still interested."));
            }
        }

        // MANY_QUESTIONS_FIRST
        if (firstQuestions.size() >= 4) {
            out.add(new Finding("MANY_QUESTIONS_FIRST", Level.SUGGESTION, firstQuestions.get(0).id(), name(firstQuestions.get(0)),
                    firstQuestions.size() + " questions before they see anything useful",
                    "Every question before the customer sees what you offer loses some of them.",
                    "Ask only what you need to suggest the right thing (2–3 questions); ask the rest after they show interest."));
        }

        // LONG_MESSAGE and NO_QUESTION
        for (Node n : def.nodes()) {
            String text = text(n);
            if (text.length() > LONG_TEXT && g.type(n).map(SAYS::contains).orElse(false)) {
                out.add(new Finding("LONG_MESSAGE", Level.SUGGESTION, n.id(), name(n),
                        "Long message (" + text.length() + " characters)",
                        "On a phone this is more than a screen; most people skim and miss the end, where your question is.",
                        "Keep it to 3–4 short lines: the result they get, one or two proof points, then the question."));
            }
            if (g.is(n, NodeType.BUTTON_MENU) && !text.isBlank() && !text.contains("?") && !text.contains("👇")) {
                out.add(new Finding("NO_QUESTION", Level.SUGGESTION, n.id(), name(n),
                        "The buttons don't come with a question",
                        "Ending with a question (\"Which one should I show you?\") makes it obvious what to do next.",
                        "End this message with a short question."));
            }
        }

        // UNHANDLED_REPLY (menus/buttons/confirmations where an unexpected reply has nowhere to go)
        for (Node n : def.nodes()) {
            NodeType t = g.type(n).orElse(null);
            if (t == null || !WAITS.contains(t)) continue;
            String port = t == NodeType.USER_INPUT ? "invalid" : "other";
            if (t.portsFor(n.cfg()).contains(port) && g.next(n.id(), port).isEmpty()) {
                out.add(new Finding("UNHANDLED_REPLY", Level.SUGGESTION, n.id(), name(n),
                        t == NodeType.USER_INPUT ? "No reply set for an answer that can't be read" : "No reply set for when they type something else",
                        "If the customer still doesn't answer after the retries, the chat just stops.",
                        "Connect the \"" + (t == NodeType.USER_INPUT ? "Invalid" : "Other") + "\" branch to a friendly goodbye that says how to start again."));
            }
        }

        // NO_GOODBYE: a path whose last step is an action (saved, notified…) with nothing said afterwards
        Set<String> flagged = new HashSet<>();
        for (List<String[]> p : paths) {
            if (p.isEmpty()) continue;
            String last = p.get(p.size() - 1)[0];
            Node n = g.node(last);
            NodeType t = g.type(n).orElse(null);
            if (t == null || ENDINGS.contains(t) || WAITS.contains(t) || SAYS.contains(t) || t.kind() == NodeType.Kind.TRIGGER) continue;
            if (flagged.add(last)) out.add(new Finding("NO_GOODBYE", Level.SUGGESTION, last, name(n),
                    "The chat stops here without a word",
                    "After \"" + name(n) + "\" nothing is said, so the customer doesn't know their request went through.",
                    "Add an End Conversation step after it with a thank-you and what happens next."));
        }

        out.sort(Comparator.comparing(Finding::level).thenComparing(Finding::code));
        long problems = out.stream().filter(f -> f.level() == Level.PROBLEM).count();
        String summary = out.isEmpty()
                ? "Looks good. I followed all " + paths.size() + " ways a customer can go through this chat and found nothing to fix."
                : "I followed all " + paths.size() + " ways a customer can go through this chat. "
                + (problems > 0 ? problems + (problems == 1 ? " thing loses customers" : " things lose customers") + " — fix " + (problems == 1 ? "it" : "these") + " first. " : "")
                + (out.size() - problems > 0 ? (out.size() - problems) + (out.size() - problems == 1 ? " suggestion" : " suggestions") + " to make it better." : "");
        return new Review(paths.size(), endings, questions, out, summary.trim());
    }

    // ------------------------------------------------------------------ helpers

    private static void walk(Graph g, String id, List<String[]> path, Set<String> onPath, List<List<String[]>> out) {
        if (out.size() >= MAX_PATHS || !onPath.add(id)) return;
        Node n = g.node(id);
        List<String> ports = n == null ? List.of() : g.type(n).map(t -> t.portsFor(n.cfg())).orElse(List.of());
        boolean any = false;
        for (String port : ports) {
            for (Edge e : g.next(id, port)) {
                any = true;
                path.add(new String[]{id, port});
                walk(g, e.target(), path, onPath, out);
                path.remove(path.size() - 1);
            }
        }
        if (!any) { List<String[]> p = new ArrayList<>(path); p.add(new String[]{id, null}); out.add(p); }
        onPath.remove(id);
    }

    /** USER_INPUT steps on the way from the trigger to the first menu (following "out"/"yes"/"true" branches). */
    private static List<Node> questionsBeforeFirstMenu(Graph g, String from) {
        List<Node> qs = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        Deque<String> todo = new ArrayDeque<>(g.next(from, "out").stream().map(Edge::target).toList());
        while (!todo.isEmpty()) {
            String id = todo.poll();
            if (!seen.add(id)) continue;
            Node n = g.node(id);
            if (n == null) continue;
            NodeType t = g.type(n).orElse(null);
            if (t == null || MENUS.contains(t) || ENDINGS.contains(t)) continue;
            if (t == NodeType.USER_INPUT) qs.add(n);
            for (String port : List.of("out", "yes", "true", "false", "valid")) g.next(id, port).forEach(e -> todo.add(e.target()));
        }
        return qs;
    }

    /** The first step after this option that says something to the customer (skipping saves, notifications and logic). */
    private static Node firstSaying(Graph g, String port, String from) {
        Deque<String> todo = new ArrayDeque<>(g.next(from, port).stream().map(Edge::target).toList());
        Set<String> seen = new HashSet<>();
        while (!todo.isEmpty()) {
            String id = todo.poll();
            if (!seen.add(id)) continue;
            Node n = g.node(id);
            if (n == null) continue;
            NodeType t = g.type(n).orElse(null);
            if (t == null) continue;
            if (SAYS.contains(t) || ENDINGS.contains(t) || WAITS.contains(t)) return n;
            for (Edge e : g.out(id)) todo.add(e.target());
        }
        return null;
    }

    private static boolean reaches(Graph g, String from, java.util.function.Predicate<Node> hit, Set<String> seen) {
        for (Edge e : g.out(from)) {
            if (!seen.add(e.target())) continue;
            Node n = g.node(e.target());
            if (n == null) continue;
            if (hit.test(n)) return true;
            if (g.type(n).map(WAITS::contains).orElse(false)) continue;   // the customer has moved on
            if (reaches(g, n.id(), hit, seen)) return true;
        }
        return false;
    }

    private static boolean personal(Node n) {
        String type = String.valueOf(n.cfg().getOrDefault("inputType", "")).toUpperCase();
        String v = (n.cfg().getOrDefault("variable", "") + " " + n.cfg().getOrDefault("prompt", "")).toLowerCase();
        return type.equals("PHONE") || type.equals("EMAIL") || v.matches("(?s).*(phone|mobile|email|e-mail|whatsapp|address|aadhaar).*");
    }

    static String text(Node n) {
        Map<String, Object> c = n.cfg();
        for (String k : List.of("text", "title", "message", "prompt")) if (c.get(k) instanceof String s && !s.isBlank()) return s;
        return "";
    }

    private static String name(Node n) { return n.label() != null && !n.label().isBlank() ? n.label() : n.id(); }
    private static String names(List<Node> ns) { return String.join(", ", ns.stream().map(ChatReviewer::name).toList()); }
    private static boolean truthy(Object o) { return o instanceof Boolean b ? b : o != null && "true".equalsIgnoreCase(String.valueOf(o)); }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> options(Object o) {
        if (!(o instanceof List<?> l)) return List.of();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object x : l) if (x instanceof Map<?, ?> m) out.add((Map<String, Object>) m);
        return out;
    }

    private static final class Graph {
        final Map<String, Node> nodes = new HashMap<>();
        final Map<String, List<Edge>> out = new HashMap<>();
        Graph(WorkflowDefinition def) {
            def.nodes().forEach(n -> nodes.put(n.id(), n));
            def.edges().forEach(e -> out.computeIfAbsent(e.source(), k -> new ArrayList<>()).add(e));
        }
        Node node(String id) { return nodes.get(id); }
        List<Edge> out(String id) { return out.getOrDefault(id, List.of()); }
        List<Edge> next(String id, String port) { return out(id).stream().filter(e -> e.port().equals(port)).toList(); }
        Optional<NodeType> type(Node n) { return n == null ? Optional.empty() : NodeType.parse(n.type()); }
        Optional<NodeType> type(String id) { return type(node(id)); }
        boolean is(Node n, NodeType t) { return type(n).map(x -> x == t).orElse(false); }
    }
}
