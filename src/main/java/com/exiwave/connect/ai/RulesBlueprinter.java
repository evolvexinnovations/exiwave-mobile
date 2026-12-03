package com.exiwave.connect.ai;

import com.exiwave.connect.ai.Blueprint.Action;
import com.exiwave.connect.ai.Blueprint.Field;
import com.exiwave.connect.ai.Blueprint.Option;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Deterministic drafting when Exi has no AI provider configured (or it didn't answer): reads the menu options, "collect …"
 * questions and "connect to our … system" phrases out of the owner's description, and fills gaps with a sensible starter
 * for the industry. Always marks what it guessed so the owner checks it.
 */
public final class RulesBlueprinter {
    private RulesBlueprinter() {}

    private static final Pattern OPTIONS = Pattern.compile("(?i)\\b(?:display|show|list|offer|options?|menu(?: with)?|choices?|give (?:them|customers) (?:the )?options?)\\b\\s*(?:of|:|-|like|such as|for)?\\s*([^.\\n]{3,400})");
    private static final Pattern SELECTS = Pattern.compile("(?i)\\bif (?:the )?(?:customer|user|they|someone|a customer|people) (?:select|selects|choose|chooses|pick|picks|tap|taps|click|clicks)\\s+(?:on\\s+)?[\"'“]?([^,.\"'”]{2,60})[\"'”]?\\s*,?\\s*(?:then\\s+)?(?:collect|ask(?: for)?|take|get|capture|request)\\s+(?:their |the |for )?([^.\\n]{2,300})");
    private static final Pattern CONNECT = Pattern.compile("(?i)\\b(?:connect|integrate|link|sync)\\s+(?:it\\s+)?(?:to|with)\\s+(?:our|my|the)?\\s*([^.,\\n]{2,80}?(?:software|system|api|crm|erp|portal|database|app|application|server|platform|tool|sheet))\\b");
    /** Plain wishes: "customers should be able to check their balance, block a card and ask about loans". */
    private static final Pattern WANTS = Pattern.compile("(?i)\\b(?:customers?|clients?|patients?|students?|parents?|people|they|users?|members?|citizens?|buyers?)\\b[^.\\n]{0,40}?\\b(?:can|could|should|must|want to|wants to|need to|needs to|be able to|able to|ask (?:us )?(?:about|for)|ask to)\\s+([^.\\n]{3,400})");
    private static final Pattern SPLIT = Pattern.compile("(?i)\\s*(?:,|;|/|\\band\\b|\\bor\\b|\\n|•|\\|)\\s*");

    public static Blueprint draft(String description, String businessName, String industry) {
        String d = description == null ? "" : description.trim();
        List<String> notes = new ArrayList<>();
        List<String> labels = new ArrayList<>();
        Matcher m = OPTIONS.matcher(d);
        if (m.find()) for (String part : SPLIT.split(m.group(1))) {
            String l = part.trim().replaceAll("(?i)^(the|an?|their|our)\\s+", "").replaceAll("[\"'“”]", "");
            if (l.length() >= 2 && l.length() <= 60 && labels.stream().noneMatch(x -> x.equalsIgnoreCase(l))) labels.add(l);
        }
        if (labels.isEmpty()) {
            Matcher w = WANTS.matcher(d);
            if (w.find()) for (String part : SPLIT.split(w.group(1))) {
                String l = part.trim().replaceAll("(?i)^(also|then|to|be able to|able to)\\s+", "").replaceAll("(?i)\\b(their|his|her|my|our|your|a|an|the)\\s+", "")
                        .replaceAll("(?i)^ask (?:us )?about\\s+", "").replaceAll("[\"'“”]", "").trim();
                if (l.length() >= 2 && l.length() <= 40 && labels.stream().noneMatch(x -> x.equalsIgnoreCase(l))) labels.add(l);
            }
        }
        Map<String, List<Field>> collect = new LinkedHashMap<>();
        Matcher s = SELECTS.matcher(d);
        while (s.find()) {
            List<Field> fs = new ArrayList<>();
            for (String part : SPLIT.split(s.group(2))) {
                String q = part.trim().replaceAll("(?i)^(the|their|a|an|your)\\s+", "").trim();
                if (q.length() < 2 || q.length() > 60) continue;
                fs.add(new Field(BlueprintCompiler.camel(q), question(q), typeOf(q)));
            }
            collect.put(s.group(1).trim().toLowerCase(Locale.ROOT), fs);
        }
        String system = null;
        Matcher c = CONNECT.matcher(d);
        if (c.find()) system = c.group(1).trim();
        if (labels.isEmpty()) {
            labels.addAll(starter(industry, d));
            notes.add("Exi couldn't find menu options in the description, so it used a starter menu for your industry — change them in the builder.");
        }
        List<Option> options = new ArrayList<>();
        for (String l : labels) {
            String key = l.toLowerCase(Locale.ROOT);
            List<Field> fields = collect.entrySet().stream().filter(e -> key.contains(e.getKey()) || e.getKey().contains(key)).map(Map.Entry::getValue).findFirst().orElse(null);
            Action a = fields != null && !fields.isEmpty() ? Action.FORM : classify(key);
            if (a == Action.FORM && (fields == null || fields.isEmpty())) fields = defaultFields(key);
            options.add(new Option(cap(l), null, a, null, fields == null ? List.of() : fields, null, a == Action.LOOKUP ? (system != null ? system : "your system") : null, List.of()));
        }
        if (options.stream().noneMatch(o -> o.action() == Action.HANDOFF) && options.size() < 10)
            options.add(new Option("Talk to our team", null, Action.HANDOFF, null, List.of(), null, null, List.of()));
        if (system != null && options.stream().noneMatch(o -> o.action() == Action.LOOKUP))
            notes.add("You mentioned " + system + ": add it under Connectors, then use a \"Call API\" step where the workflow should read from it.");
        String name = (businessName == null || businessName.isBlank() ? "" : businessName + " — ") + "Welcome";
        return new Blueprint(name, "Welcome to {{business.name}}! 👋", "How can we help you today?", options, notes);
    }

    static Action classify(String k) {
        if (k.matches(".*\\b(block\\w*|lost|stolen|fraud\\w*|freeze|unauthori[sz]ed)\\b.*")) return Action.HANDOFF;
        if (k.matches(".*\\b(emergency|support|agent|person|human|talk|speak|call|contact|help ?desk|helpline|customer care|complain\\w*)\\b.*")) return k.contains("complain") ? Action.FORM : Action.HANDOFF;
        if (k.matches(".*\\b(book\\w*|appointment\\w*|apply|application|admission\\w*|enquir\\w*|inquir\\w*|register\\w*|registration|request\\w*|order now|quote|feedback|loan\\w*|insurance|open (an )?account|reservation\\w*|reserve|schedule)\\b.*")) return Action.FORM;
        if (k.matches(".*\\b(status|report\\w*|balance|track\\w*|availability|available|result\\w*|statement\\w*|bill\\w*|due|outstanding|where is)\\b.*")) return Action.LOOKUP;
        // "See sarees", "Browse our cakes", "View new arrivals": showing things is the product catalogue.
        if (k.matches("^(see|show|browse|view|explore|check out|look at)\\b.*") && !k.matches(".*\\b(timing\\w*|hours|address|location|map|fee\\w*|price\\w*|rate\\w*)\\b.*")) return Action.PRODUCTS;
        if (k.matches(".*\\b(product\\w*|catalog\\w*|shop\\w*|buy|offer\\w*|deal\\w*|course\\w*|menu|collection\\w*|service\\w*|plan\\w*|room\\w*|package\\w*|propert\\w*|vehicle\\w*|car\\w*|job\\w*|opening\\w*|position\\w*)\\b.*")) return Action.PRODUCTS;
        return Action.INFO;
    }

    private static List<Field> defaultFields(String k) {
        if (k.contains("appointment") || k.contains("book")) return List.of(new Field("name", "What is your full name?", "TEXT"), new Field("preferredDate", "Which date suits you? (DD-MM-YYYY)", "DATE"), new Field("preferredTime", "What time do you prefer?", "TEXT"));
        if (k.contains("admission") || k.contains("apply")) return List.of(new Field("name", "What is your full name?", "TEXT"), new Field("email", "Your email address?", "EMAIL"), new Field("interest", "Which course or position are you interested in?", "TEXT"));
        return List.of(new Field("name", "What is your full name?", "TEXT"), new Field("details", "How can we help? Please describe it in a few words.", "TEXT"));
    }

    private static String question(String q) {
        String l = q.toLowerCase(Locale.ROOT);
        if (l.contains("date")) return "Which " + l + " suits you? (DD-MM-YYYY)";
        if (l.contains("time")) return "What " + l + " would you like?";
        if (l.contains("email")) return "What is your email address?";
        if (l.contains("phone") || l.contains("mobile")) return "What is your phone number?";
        if (l.equals("name") || l.endsWith(" name")) return "What is your " + l + "?";
        return "Which " + l + " would you like?";
    }

    private static String typeOf(String q) {
        String l = q.toLowerCase(Locale.ROOT);
        if (l.contains("date")) return "DATE";
        if (l.contains("email")) return "EMAIL";
        if (l.contains("phone") || l.contains("mobile")) return "PHONE";
        if (l.matches(".*\\b(age|count|number of|quantity|guests)\\b.*")) return "NUMBER";
        return "TEXT";
    }

    static List<String> starter(String industry, String d) {
        String k = ((industry == null ? "" : industry) + " " + d).toLowerCase(Locale.ROOT);
        if (k.matches(".*(hospital|clinic|health|doctor|diagnostic|pharma|dental).*")) return List.of("Book an appointment", "Doctor availability", "Lab reports", "Emergency assistance");
        if (k.matches(".*(bank|financ|loan|insur|nbfc|credit).*")) return List.of("Account services", "Card services", "Apply for a loan", "Report fraud");
        if (k.matches(".*(school|college|universit|educat|course|coaching).*")) return List.of("Courses", "Admission enquiry", "Fee details", "Talk to a counsellor");
        if (k.matches(".*(hotel|restaurant|cafe|hospitality|resort).*")) return List.of("Book a table", "Our menu", "Location and timings", "Talk to us");
        if (k.matches(".*(retail|shop|store|ecommerce|e-commerce|fashion|grocery).*")) return List.of("Shop products", "Track my order", "Offers", "Talk to us");
        if (k.matches(".*(real estate|property|builder|apartment).*")) return List.of("Available properties", "Book a site visit", "Talk to an advisor");
        if (k.matches(".*(job|recruit|hiring|staffing).*")) return List.of("Open positions", "Apply for a job", "Application status");
        return List.of("About us", "Our services", "Request a callback");
    }

    private static String cap(String s) { return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1); }
}
