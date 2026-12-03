package com.exiwave.connect.ai;

import com.exiwave.connect.ai.Blueprint.Action;
import com.exiwave.connect.ai.Blueprint.Field;
import com.exiwave.connect.ai.Blueprint.Option;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import com.exiwave.connect.workflow.WorkflowDefinition.Position;

import java.util.*;
import java.util.regex.Pattern;

/**
 * Turns a {@link Blueprint} into a regular, editable workflow definition using only existing step types. Pure function:
 * everything it produces goes through the normal validator, and nothing is saved or published here.
 */
public final class BlueprintCompiler {
    private BlueprintCompiler() {}

    static final int MAX_OPTIONS = 10;
    static final int MAX_FIELDS = 8;
    private static final Pattern SECRET = Pattern.compile("(?i).*(otp|pin|password|passcode|cvv|cvc|card ?number|aadhaar|upi ?pin|mpin).*");
    private static final Pattern VARIABLE = Pattern.compile("[A-Za-z][A-Za-z0-9_]{0,31}");

    public record Compiled(WorkflowDefinition definition, List<String> notes, List<String> sampleConversation) {}

    public static Compiled compile(Blueprint bp, UUID businessAccountId) {
        Ctx c = new Ctx();
        Map<String, Object> trig = new LinkedHashMap<>();
        if (businessAccountId != null) trig.put("businessAccountId", businessAccountId.toString());
        trig.put("entry", true);
        c.node("greet", "TRIGGER_GREETING", "Customer says Hi", 0, 0, trig);
        String welcome = clip(nonBlank(bp.welcome(), "Welcome to {{business.name}}!"), 1000);
        c.node("welcome", "SEND_TEXT", "Welcome", 0, 140, Map.of("text", welcome));
        c.edge("greet", "welcome", "out");
        List<Option> opts = sanitize(bp.options(), true, c.notes);
        if (opts.isEmpty()) opts = List.of(new Option("Talk to us", null, Action.HANDOFF, null, List.of(), null, null, List.of()));
        String menuTitle = clip(nonBlank(bp.menuTitle(), "How can we help you today?"), 500);
        menu(c, "menu", "Main menu", menuTitle, opts, 0, 280, "welcome", "out", true);
        c.sample.add(0, "Customer: Hi");
        c.sample.add(1, "Business: " + welcome.replace("{{business.name}}", "<your business>"));
        List<String> notes = new ArrayList<>(c.notes);
        if (bp.missing() != null) for (String m : bp.missing()) if (m != null && !m.isBlank() && notes.size() < 20) notes.add(clip(m.trim(), 300));
        return new Compiled(new WorkflowDefinition(c.nodes, c.edges), dedupe(notes), c.sample);
    }

    /**
     * "Reply when a customer sends a word": a keyword trigger followed by one action (an answer, a few questions, the
     * product list, an order check or a person taking over).
     */
    public static Compiled compileKeyword(List<String> keywords, String match, Option action, UUID businessAccountId) {
        Ctx c = new Ctx();
        List<String> words = new ArrayList<>();
        if (keywords != null) for (String k : keywords) {
            if (k == null) continue;
            String w = k.trim().replaceAll("\\s+", " ");
            if (!w.isEmpty() && w.length() <= 60 && words.stream().noneMatch(x -> x.equalsIgnoreCase(w)) && words.size() < 20) words.add(w);
        }
        Map<String, Object> trig = new LinkedHashMap<>();
        if (businessAccountId != null) trig.put("businessAccountId", businessAccountId.toString());
        trig.put("keywords", words);
        trig.put("match", match != null && Set.of("WHOLE_WORD", "EXACT", "STARTS_WITH").contains(match) ? match : "WHOLE_WORD");
        c.node("kw", "TRIGGER_KEYWORD", "Customer sends: " + clip(String.join(", ", words), 90), 0, 0, trig);
        if (words.isEmpty()) c.notes.add("Add at least one word customers send (for example \"price\" or \"timings\").");
        List<Option> one = sanitize(action == null ? List.of() : List.of(action), false, c.notes);
        Option op = one.isEmpty() ? new Option("Reply", null, Action.INFO, null, List.of(), null, null, List.of()) : one.get(0);
        c.sample.add("Customer: " + (words.isEmpty() ? "<your word>" : words.get(0)));
        branch(c, "reply", op, 0, 150, "kw", "out", true);
        return new Compiled(new WorkflowDefinition(c.nodes, c.edges), dedupe(c.notes), c.sample);
    }

    /**
     * "Remind me / my team at a fixed time": a calendar schedule, then a notification to each chosen person (it rings their
     * phone and lands in their ExiWave inbox), optionally also a task on the Tasks page.
     */
    public static Compiled compileReminder(String time, List<String> days, List<UUID> recipients, String title, String message, boolean createTask) {
        Ctx c = new Ctx();
        Map<String, Object> trig = new LinkedHashMap<>();
        trig.put("time", nonBlank(time, "09:00"));
        trig.put("days", days == null ? List.of() : days);
        c.node("when", "TRIGGER_SCHEDULE", "At " + nonBlank(time, "09:00"), 0, 0, trig);
        String t = clip(nonBlank(title, "Reminder"), 120);
        String m = clip(nonBlank(message, t), 1000);
        String prev = "when";
        List<String> prevPorts = List.of("out");
        double y = 150;
        List<UUID> people = recipients == null ? List.of() : recipients.stream().filter(Objects::nonNull).distinct().limit(20).toList();
        if (people.isEmpty()) c.notes.add("Choose who gets the reminder.");
        for (int i = 0; i < people.size(); i++) {
            String id = "notify_" + i;
            c.node(id, "SEND_NOTIFICATION", people.size() == 1 ? "Send reminder" : "Send reminder " + (i + 1), 0, y, Map.of("recipient", people.get(i).toString(), "title", t, "message", m));
            for (String port : prevPorts) c.edge(prev, id, port);
            prev = id; prevPorts = List.of("out", "error"); y += 130;   // one person who left the team doesn't stop the others
        }
        if (createTask) {
            c.node("task", "CREATE_REVIEW_TASK", "Task: " + clip(t, 60), 0, y, Map.of("title", t, "details", m, "priority", "NORMAL"));
            for (String port : prevPorts) c.edge(prev, "task", port);
        }
        c.sample.add("(at " + nonBlank(time, "09:00") + ") Phone: " + t + " — " + clip(m, 80));
        return new Compiled(new WorkflowDefinition(c.nodes, c.edges), dedupe(c.notes), c.sample);
    }

    private static void menu(Ctx c, String id, String label, String title, List<Option> opts, double x, double y, String from, String port, boolean top) {
        List<Map<String, Object>> o = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        for (Option op : opts) o.add(Map.of("id", c.optionId(op.label(), ids), "label", clip(op.label(), 60)));
        c.node(id, "SERVICE_MENU", label, x, y, Map.of("title", title, "options", o));
        c.edge(from, id, port);
        if (top) {
            c.sample.add("Business: " + title);
            for (int i = 0; i < opts.size(); i++) c.sample.add("   " + (i + 1) + ". " + opts.get(i).label());
        }
        double span = 300;
        for (int i = 0; i < opts.size(); i++) {
            Option op = opts.get(i);
            double bx = x + (i - (opts.size() - 1) / 2.0) * span * (top ? 1 : 0.8);
            branch(c, id + "_" + i, op, bx, y + 170, id, String.valueOf(o.get(i).get("id")), top && i == 0);
        }
    }

    private static void branch(Ctx c, String id, Option op, double x, double y, String from, String port, boolean narrate) {
        String label = op.label();
        if (narrate) c.sample.add("Customer: (taps) " + label);
        switch (op.action()) {
            case INFO -> {
                String text = nonBlank(op.text(), null);
                if (text == null) { text = label + " — tell customers about this here."; c.notes.add("Write the text customers see for \"" + label + "\"."); }
                c.node(id, "SEND_TEXT", label, x, y, Map.of("text", clip(text, 1000)));
                c.edge(from, id, port);
                c.node(id + "_end", "END_CONVERSATION", "Anything else?", x, y + 140, Map.of("text", "Anything else I can help with?", "offerMenu", true));
                c.edge(id, id + "_end", "out");
                if (narrate) c.sample.add("Business: " + clip(text, 120));
            }
            case FORM -> {
                List<Field> fields = fields(op.fields(), c.notes, label);
                if (fields.isEmpty()) fields = List.of(new Field("details", "Please tell us what you need.", "TEXT"));
                String prev = from, prevPort = port;
                double yy = y;
                for (int i = 0; i < fields.size(); i++) {
                    Field f = fields.get(i);
                    String nid = id + "_q" + i;
                    c.node(nid, "USER_INPUT", clip(f.question(), 60), x, yy, Map.of("prompt", clip(f.question(), 500), "variable", f.variable(), "inputType", type(f.type()), "attempts", 2));
                    c.edge(prev, nid, prevPort);
                    if (narrate) { c.sample.add("Business: " + f.question()); c.sample.add("Customer: <answer>"); }
                    prev = nid; prevPort = "out"; yy += 130;
                }
                StringBuilder summary = new StringBuilder("Please confirm:");
                StringBuilder details = new StringBuilder();
                for (Field f : fields) { summary.append("\n• ").append(human(f.variable())).append(": {{vars.").append(f.variable()).append("}}"); details.append(human(f.variable())).append(": {{vars.").append(f.variable()).append("}}\n"); }
                c.node(id + "_ok", "CONFIRMATION", "Confirm", x, yy, Map.of("text", clip(summary.toString(), 1000)));
                c.edge(prev, id + "_ok", prevPort);
                c.node(id + "_task", "CREATE_REVIEW_TASK", label + " request", x, yy + 130, Map.of("title", clip(label + " — {{customer.name}}", 120),
                        "details", clip(details.toString().trim(), 1000), "priority", "NORMAL"));
                c.edge(id + "_ok", id + "_task", "yes");
                String thanks = clip(nonBlank(op.text(), "Thank you! Our team has your request and will reply here soon."), 1000);
                c.node(id + "_thanks", "SEND_TEXT", "Thank you", x, yy + 260, Map.of("text", thanks));
                c.edge(id + "_task", id + "_thanks", "out");
                c.node(id + "_end", "END_CONVERSATION", "Anything else?", x, yy + 390, Map.of("text", "Anything else I can help with?", "offerMenu", true));
                c.edge(id + "_thanks", id + "_end", "out");
                c.node(id + "_no", "END_CONVERSATION", "Not now", x + 220, yy + 130, Map.of("text", "No problem — nothing was sent.", "offerMenu", true));
                c.edge(id + "_ok", id + "_no", "no");
                if (narrate) { c.sample.add("Business: " + summary.toString().replace("\n", " ")); c.sample.add("Customer: (taps) Yes"); c.sample.add("Business: " + thanks); }
            }
            case PRODUCTS -> {
                Map<String, Object> cfg = new LinkedHashMap<>();
                cfg.put("title", clip(label, 120));
                if (op.category() != null && !op.category().isBlank()) cfg.put("category", clip(op.category().trim(), 60));
                cfg.put("itemType", "ANY");
                cfg.put("limit", 10);
                c.node(id, "PRODUCT_LIST", label, x, y, cfg);
                c.edge(from, id, port);
                c.node(id + "_item", "PRODUCT_DETAILS", "Details", x, y + 140, Map.of("showLink", true));
                c.edge(id, id + "_item", "selected");
                c.node(id + "_end", "END_CONVERSATION", "Anything else?", x, y + 280, Map.of("text", "Anything else I can help with?", "offerMenu", true));
                c.edge(id + "_item", id + "_end", "out");
                c.node(id + "_none", "END_CONVERSATION", "Nothing to show", x + 220, y + 140, Map.of("text", "We'll have this ready soon.", "offerMenu", true));
                c.edge(id, id + "_none", "other");
                c.notes.add("Add published items" + (cfg.containsKey("category") ? " in the category \"" + cfg.get("category") + "\"" : "") + " to your Product Catalog for \"" + label + "\".");
                if (narrate) c.sample.add("Business: (cards from your catalog)");
            }
            case LOOKUP -> {
                Field ref = op.fields() == null || op.fields().isEmpty() ? null : fields(op.fields(), c.notes, label).stream().findFirst().orElse(null);
                if (ref == null) ref = new Field("reference", "Please share your reference number.", "TEXT");
                String conn = cleanId(op.connectorId());
                String lpath = op.lookupPath() == null || op.lookupPath().isBlank() ? null : op.lookupPath().trim();
                boolean ready = conn != null && lpath != null && lpath.startsWith("/") && lpath.contains("{answer}") && !lpath.contains("://") && !lpath.contains("..");
                if (!ready) {   // no system chosen yet: it still works — the question goes to the team, and the owner is told how to automate it
                    String system = op.system() == null || op.system().isBlank() ? "your system" : op.system().trim();
                    c.notes.add("\"" + label + "\": connect " + system + " (guided setup → Look it up in my system, or Systems & APIs) so it answers by itself. Until then your team replies.");
                    branch(c, id, new Option(label, op.description(), Action.FORM, nonBlank(op.text(), "Thanks! Our team will check and reply here shortly."),
                            List.of(ref), null, null, List.of()), x, y, from, port, narrate);
                    return;
                }
                c.node(id + "_q", "USER_INPUT", clip(ref.question(), 60), x, y, Map.of("prompt", clip(ref.question(), 500), "variable", ref.variable(), "inputType", type(ref.type()), "attempts", 2));
                c.edge(from, id + "_q", port);
                Map<String, Object> api = new LinkedHashMap<>();
                if (ready) api.put("connectorId", conn);
                api.put("method", "GET");
                api.put("path", ready ? lpath.replace("{answer}", "{{vars." + ref.variable() + "}}") : "/" + slug(label) + "?ref={{vars." + ref.variable() + "}}");
                c.node(id + "_api", "CALL_API", "Look up: " + label, x, y + 130, api);
                c.edge(id + "_q", id + "_api", "out");
                String reply = ready && op.reply() != null && !op.reply().isBlank() ? replyTemplate(op.reply(), id + "_api") : "Here are the details: {{nodes." + id + "_api.output.body.summary}}";
                c.node(id + "_res", "SEND_TEXT", "Result", x, y + 260, Map.of("text", clip(reply, 1000)));
                c.edge(id + "_api", id + "_res", "out");
                c.node(id + "_end", "END_CONVERSATION", "Anything else?", x, y + 390, Map.of("text", "Anything else I can help with?", "offerMenu", true));
                c.edge(id + "_res", id + "_end", "out");
                c.node(id + "_err", "HANDOFF", "Couldn't check", x + 220, y + 260, Map.of("message", "We couldn't check that just now. A person from our team will look into it and reply here.",
                        "title", clip(label + " — {{vars." + ref.variable() + "}}", 120), "priority", "NORMAL"));
                c.edge(id + "_api", id + "_err", "error");
                String system = op.system() == null || op.system().isBlank() ? "your system" : op.system().trim();
                if (narrate) { c.sample.add("Business: " + ref.question()); c.sample.add("Customer: <answer>"); c.sample.add("Business: " + (ready ? clip(op.reply(), 120) : "Here are the details: … (from " + system + ")")); }
            }
            case ORDER_STATUS -> {
                Field q = firstField(op, "orderNumber", "Please send your order number.");
                String conn = cleanId(op.connectorId());
                if (conn == null) {   // no order system yet: the team answers, and the owner is told how to automate it
                    c.notes.add("\"" + label + "\": connect your order system (Systems & APIs → Connect order system) so it answers by itself. Until then your team replies.");
                    branch(c, id, new Option(label, op.description(), Action.FORM, nonBlank(op.text(), "Thanks! Our team will check your order and reply here shortly."),
                            List.of(q), null, null, List.of()), x, y, from, port, narrate);
                    return;
                }
                c.node(id + "_q", "USER_INPUT", clip(q.question(), 60), x, y, Map.of("prompt", clip(q.question(), 500), "variable", q.variable(), "inputType", "TEXT", "attempts", 2));
                c.edge(from, id + "_q", port);
                c.node(id + "_look", "ORDER_LOOKUP", "Look up the order", x, y + 130, Map.of("connectorId", conn, "orderNumber", "{{vars." + q.variable() + "}}"));
                c.edge(id + "_q", id + "_look", "out");
                c.node(id + "_res", "SEND_TEXT", "Order status", x, y + 260, Map.of("text", "{{nodes." + id + "_look.output.summary}}"));
                c.edge(id + "_look", id + "_res", "found");
                c.node(id + "_end", "END_CONVERSATION", "Anything else?", x, y + 390, Map.of("text", "Anything else I can help with?", "offerMenu", true));
                c.edge(id + "_res", id + "_end", "out");
                c.node(id + "_none", "END_CONVERSATION", "Not found", x + 240, y + 260, Map.of("text",
                        "We couldn't find {{vars." + q.variable() + "}}. Please check the number and try again.", "offerMenu", true));
                c.edge(id + "_look", id + "_none", "not_found");
                c.node(id + "_err", "HANDOFF", "Couldn't check", x - 240, y + 260, Map.of("message", "A person from our team will check this order and reply here.",
                        "title", clip(label + " — order {{vars." + q.variable() + "}}", 120), "priority", "NORMAL"));
                c.edge(id + "_look", id + "_err", "error");
                if (narrate) { c.sample.add("Business: " + q.question()); c.sample.add("Customer: 1001"); c.sample.add("Business: Order 1001: Shipped. Track it here: …"); }
            }
            case RETURN -> {
                String low = label.toLowerCase(Locale.ROOT);
                String kind = low.contains("cancel") ? "CANCEL" : low.contains("exchange") && !low.contains("return") ? "EXCHANGE" : "RETURN";
                String what = switch (kind) { case "CANCEL" -> "cancellation"; case "EXCHANGE" -> "exchange"; default -> "return or exchange"; };
                Field order = firstField(op, "orderNumber", "Please send your order number.");
                Field reason = op.fields() != null && op.fields().size() > 1 ? fields(op.fields(), c.notes, label).stream().skip(1).findFirst().orElse(null) : null;
                if (reason == null) reason = new Field("reason", "What would you like to " + (kind.equals("CANCEL") ? "cancel" : "return or exchange") + ", and why?", "TEXT");
                String conn = cleanId(op.connectorId());
                c.node(id + "_q", "USER_INPUT", clip(order.question(), 60), x, y, Map.of("prompt", clip(order.question(), 500), "variable", order.variable(), "inputType", "TEXT", "attempts", 2));
                c.edge(from, id + "_q", port);
                c.node(id + "_why", "USER_INPUT", clip(reason.question(), 60), x, y + 130, Map.of("prompt", clip(reason.question(), 500), "variable", reason.variable(), "inputType", "TEXT", "attempts", 2));
                c.edge(id + "_q", id + "_why", "out");
                c.node(id + "_ok", "CONFIRMATION", "Confirm", x, y + 260, Map.of("text", "Please confirm your " + what + " request:\n• Order: {{vars." + order.variable() + "}}\n• Details: {{vars." + reason.variable() + "}}"));
                c.edge(id + "_why", id + "_ok", "out");
                String afterYes = id + "_task";
                if (conn != null) {
                    c.node(id + "_rec", "ORDER_UPDATE", "Note it on the order", x, y + 390, Map.of("connectorId", conn, "orderNumber", "{{vars." + order.variable() + "}}",
                            "kind", kind, "reason", "{{vars." + reason.variable() + "}}"));
                    c.edge(id + "_ok", id + "_rec", "yes");
                    c.edge(id + "_rec", id + "_task", "out");
                    c.edge(id + "_rec", id + "_task", "error");
                } else {
                    c.edge(id + "_ok", afterYes, "yes");
                    c.notes.add("\"" + label + "\": connect your order system to also note the request on the order. Your team gets a task either way.");
                }
                double ty = y + (conn != null ? 520 : 390);
                c.node(id + "_task", "CREATE_REVIEW_TASK", capitalize(what) + " request", x, ty, Map.of("title", clip(capitalize(what) + " — order {{vars." + order.variable() + "}}", 120),
                        "details", "Order: {{vars." + order.variable() + "}}\nDetails: {{vars." + reason.variable() + "}}\nCustomer: {{customer.name}}", "priority", "NORMAL"));
                String thanks = clip(nonBlank(op.text(), "Thank you! We've noted your " + what + " request. Our team will reply here with the next steps."), 1000);
                c.node(id + "_thanks", "SEND_TEXT", "Thank you", x, ty + 130, Map.of("text", thanks));
                c.edge(id + "_task", id + "_thanks", "out");
                c.node(id + "_end", "END_CONVERSATION", "Anything else?", x, ty + 260, Map.of("text", "Anything else I can help with?", "offerMenu", true));
                c.edge(id + "_thanks", id + "_end", "out");
                c.node(id + "_no", "END_CONVERSATION", "Not now", x + 240, y + 390, Map.of("text", "No problem — nothing was sent.", "offerMenu", true));
                c.edge(id + "_ok", id + "_no", "no");
                if (narrate) { c.sample.add("Business: " + order.question()); c.sample.add("Customer: 1001"); c.sample.add("Business: " + reason.question()); c.sample.add("Business: " + thanks); }
            }
            case HANDOFF -> {
                boolean urgent = label.toLowerCase(Locale.ROOT).matches(".*(emergency|urgent|ambulance|fraud|block|stolen|lost).*");
                String msg = clip(nonBlank(op.text(), urgent ? "Connecting you to our team right away." : "A person from our team will reply here shortly."), 1000);
                c.node(id, "HANDOFF", label, x, y, Map.of("message", msg, "title", clip(label + " — {{customer.name}}", 120), "priority", urgent ? "HIGH" : "NORMAL"));
                c.edge(from, id, port);
                if (urgent) c.notes.add("\"" + label + "\" is marked HIGH priority. If it is a real emergency service, also show your emergency phone number in the message.");
                if (narrate) c.sample.add("Business: " + msg);
            }
            case SUBMENU -> {
                List<Option> subs = sanitize(op.submenu(), false, c.notes);
                if (subs.isEmpty()) { branch(c, id, new Option(label, op.description(), Action.INFO, op.text(), List.of(), null, null, List.of()), x, y, from, port, narrate); return; }
                menu(c, id, label, clip(nonBlank(op.text(), label + " — choose one:"), 500), subs, x, y, from, port, false);
                if (narrate) { c.sample.add("Business: " + label + " — choose one:"); subs.forEach(s -> c.sample.add("   • " + s.label())); }
            }
        }
    }

    // ---------------------------------------------------------------- helpers

    private static Field firstField(Option op, String variable, String question) {
        if (op.fields() != null) for (Field f : op.fields())
            if (f != null && f.question() != null && !f.question().isBlank()) {
                String v = f.variable() == null || f.variable().isBlank() ? variable : camel(f.variable());
                return new Field(VARIABLE.matcher(v).matches() ? v : variable, clip(f.question().trim(), 500), "TEXT");
            }
        return new Field(variable, question, "TEXT");
    }
    private static String cleanId(String id) {
        if (id == null) return null;
        try { return UUID.fromString(id.trim()).toString(); } catch (IllegalArgumentException e) { return null; }
    }
    private static String capitalize(String s) { return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1); }

    private static List<Option> sanitize(List<Option> in, boolean allowSub, List<String> notes) {
        List<Option> out = new ArrayList<>();
        if (in == null) return out;
        for (Option o : in) {
            if (o == null || o.label() == null || o.label().isBlank()) continue;
            if (out.size() >= MAX_OPTIONS) { notes.add("Only the first 10 options were used (a menu shows at most 10)."); break; }
            Action a = o.action() == null ? Action.INFO : o.action();
            if (a == Action.SUBMENU && !allowSub) a = Action.INFO;
            out.add(new Option(cleanLabel(o.label()), o.description(), a, o.text(), o.fields() == null ? List.of() : o.fields(), o.category(), o.system(),
                    o.submenu() == null ? List.of() : o.submenu(), o.connectorId(), o.lookupPath(), o.reply()));
        }
        return out;
    }

    private static List<Field> fields(List<Field> in, List<String> notes, String label) {
        List<Field> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        if (in == null) return out;
        for (Field f : in) {
            if (f == null || f.question() == null || f.question().isBlank()) continue;
            String v = f.variable() == null || f.variable().isBlank() ? camel(f.question()) : camel(f.variable());
            if (SECRET.matcher(v).matches() || SECRET.matcher(f.question()).matches()) {
                notes.add("\"" + label + "\": a question about OTP / PIN / password / card data was left out — never collect those in chat.");
                continue;
            }
            if (!VARIABLE.matcher(v).matches() || !seen.add(v)) continue;
            String q = f.question().trim();
            if (!q.endsWith("?") && !q.endsWith(".") && q.split("\\s+").length <= 4) q = "Please share your " + q.toLowerCase(Locale.ROOT) + ".";
            out.add(new Field(v, clip(q, 500), f.type()));
            if (out.size() >= MAX_FIELDS) break;
        }
        return out;
    }

    static String camel(String s) {
        // "orderNumber" stays orderNumber (camel humps are word breaks), so the confirmation can say "Order number".
        String[] w = s.replaceAll("([a-z0-9])([A-Z])", "$1 $2").replaceAll("[^A-Za-z0-9 ]", " ").trim().toLowerCase(Locale.ROOT).split("\\s+");
        StringBuilder b = new StringBuilder();
        for (String x : w) {
            if (x.isEmpty() || Set.of("please", "share", "your", "the", "a", "an", "what", "is", "which", "you", "would", "like", "enter", "tell", "us").contains(x) && w.length > 1) continue;
            b.append(b.length() == 0 ? x : Character.toUpperCase(x.charAt(0)) + x.substring(1));
            if (b.length() > 28) break;
        }
        String v = b.length() == 0 ? "answer" : b.toString();
        if (!Character.isLetter(v.charAt(0))) v = "v" + v;
        return v.length() > 32 ? v.substring(0, 32) : v;
    }

    private static String human(String variable) {
        String s = variable.replaceAll("([a-z])([A-Z])", "$1 $2").toLowerCase(Locale.ROOT);
        return Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    private static String type(String t) {
        if (t == null) return "TEXT";
        String u = t.trim().toUpperCase(Locale.ROOT);
        return Set.of("TEXT", "NUMBER", "EMAIL", "PHONE", "DATE").contains(u) ? u : "TEXT";
    }

    /** "Balance: ₹{balance}" → "Balance: ₹{{nodes.<api>.output.body.balance}}". Only simple field paths are turned into values. */
    static String replyTemplate(String reply, String apiNode) {
        return java.util.regex.Pattern.compile("(?<!\\{)\\{([A-Za-z0-9_][A-Za-z0-9_.]{0,80})\\}(?!\\})").matcher(reply.trim())
                .replaceAll(m -> java.util.regex.Matcher.quoteReplacement(PRIVATE.matcher(m.group(1)).find() ? "••••" : "{{nodes." + apiNode + ".output.body." + m.group(1) + "}}"));
    }

    /** Values that are never put in a chat message, whatever the owner typed: passwords, PINs, OTPs, card / account numbers, keys. */
    static final Pattern PRIVATE = Pattern.compile("(?i)(pass(word|code)?|(^|[._])pin($|[._])|otp|cvv|cvc|card.?(no|num)|cardnumber|iban|account.?(no|num)|secret|token|api.?key|aadh?aar|(^|[._])pan($|[._])|ssn|dob|date.?of.?birth|birth.?date)");

    static String slug(String s) {
        String x = s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("(^-+|-+$)", "");
        if (x.isEmpty()) x = "option";
        if (!Character.isLetterOrDigit(x.charAt(0))) x = "o" + x;
        return x.length() > 28 ? x.substring(0, 28).replaceAll("-+$", "") : x;
    }

    private static String cleanLabel(String s) {
        String t = s.trim().replaceAll("\\s+", " ").replaceAll("^[-•*\\d.)\\s]+", "");
        if (t.isEmpty()) t = s.trim();
        t = Character.toUpperCase(t.charAt(0)) + t.substring(1);
        return t.length() > 60 ? t.substring(0, 60) : t;
    }

    private static String nonBlank(String s, String d) { return s == null || s.isBlank() ? d : s.trim(); }

    private static String clip(String s, int n) { return s == null ? "" : s.length() > n ? s.substring(0, n) : s; }

    private static List<String> dedupe(List<String> in) { return new ArrayList<>(new LinkedHashSet<>(in)); }

    private static final class Ctx {
        final List<Node> nodes = new ArrayList<>();
        final List<Edge> edges = new ArrayList<>();
        final List<String> notes = new ArrayList<>();
        final List<String> sample = new ArrayList<>();
        void node(String id, String type, String label, double x, double y, Map<String, Object> cfg) {
            nodes.add(new Node(id, type, clip(label, 120), new Position(Math.round(x), Math.round(y)), cfg, null, null));
        }
        void edge(String from, String to, String port) { edges.add(new Edge(from + "-" + port + "-" + to, from, to, port)); }
        String optionId(String label, Set<String> used) {
            String base = slug(label);
            if (base.length() > 30) base = base.substring(0, 30);
            String id = base;
            for (int i = 2; !used.add(id); i++) id = (base.length() > 28 ? base.substring(0, 28) : base) + "-" + i;
            return id;
        }
    }
}
