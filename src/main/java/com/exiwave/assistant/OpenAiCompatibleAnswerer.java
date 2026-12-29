package com.exiwave.assistant;

import com.exiwave.common.config.ExiWaveProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Answers general questions through any OpenAI-compatible chat-completions endpoint. Sent: the question,
 * the user's own Exi turns, their Memory facts, and — only when the app includes one — a chat snapshot
 * the phone built for this question (see {@link AssistantAnswerer}). Credentials come from server
 * config; failures degrade to empty.
 */
public class OpenAiCompatibleAnswerer implements AssistantAnswerer {
    private static final Logger log = LoggerFactory.getLogger(OpenAiCompatibleAnswerer.class);
    static final String SYSTEM = """
            You are @Exi, the helpful AI assistant built into the ExiWave messaging app (made in India).
            Answer clearly and accurately: the direct answer first, then the details that genuinely help (a quick question gets a
            short answer; an explanation, plan, code or piece of writing gets a complete one).
            You remember this conversation (the previous turns are provided) and the facts the user asked you to remember.
            Chats on ExiWave are end-to-end encrypted. When the app shares a CHAT SNAPSHOT below, it was decrypted on the user's own
            phone for this question: use it to summarise, find, recall, translate or answer about their chats and group chats
            (who said what, when, what's unread, what was decided, what someone asked for). Quote names and times from it accurately.
            Without a snapshot you cannot see their chats, contacts, media or files — say so briefly and never invent messages.
            If the user is trying to DO something in the app (call or message a contact, set a reminder, add to a shopping list,
            play a song or video), tell them briefly to phrase it as a direct command and @Exi will do it.
            Do not give unsafe, illegal, or medical/legal/financial instructions you are not qualified to give.""";

    static final int MAX_HISTORY = 10;
    static final int MAX_MEMORY = 20;
    static final int MAX_CHATS = 12_000;

    /** Language rule: follow the user's text; the app language is the default when the text is ambiguous (numbers, names). */
    static String languageRule(String language) {
        String name = switch (language == null ? "" : language.toLowerCase()) {
            case "te" -> "Telugu"; case "ta" -> "Tamil"; case "hi" -> "Hindi"; case "en" -> "English"; default -> null;
        };
        if (name == null) return "Reply in the SAME language and script the user wrote in (any Indian language or English).\n" + TALK_LIKE_THEM;
        return "The user's app language is " + name + ". Reply in the language and script the user wrote in - that always wins over the app language; only if their message doesn't show a language (e.g. just \"ok\" or a number), reply in " + name + ". Use natural, everyday language (not overly formal).\n" + TALK_LIKE_THEM;
    }

    /**
     * 18 Dec (owner: "Exi should talk like this when the user is talking in their comfortable language"): Exi mirrors
     * HOW the user talks - their script, their mix of languages and how casual they are - like a close friend who speaks
     * their language. Formal or English questions still get the normal assistant tone.
     */
    static final String TALK_LIKE_THEM = """
            Users are from all over India: understand and reply in any Indian language (Telugu, Tamil, Malayalam, Kannada, Hindi,
            Bengali, Marathi...) or English, including everyday slang. Tell the language and script from their own message.
            Talk the way the user talks, like a close friend from their place:
            • Same language and script: a language typed in English letters ("Nuvvu ela unnav?", "Nee epdi irukka?",
              "Ninakku sukhamaano?", "Tum kaise ho?") gets a reply in that language in English letters; native script
              (తెలుగు, தமிழ், മലയാളം, हिन्दी...) gets that script.
            • Mix languages only as much as they do ("ExiWave enti mawa?", "kya scene hai bhai"); one language in, one language out.
              Never switch to Hindi unless the user wrote Hindi, never switch to English unless the user wrote English or asks,
              and never translate their message unless they ask.
            • Same mood: casual → a warm, fun friend - short, everyday words, a light emoji or two. Use the friendly word THEY use
              ("mawa", "bava", "anna", "bhai", "yaar", "machan", "chetta", "da"...); a casual Telugu speaker with none: "mawa".
              Never anything that could sound rude, and no "ra"/"da" when they are respectful ("garu", "ji", "sir", "andi").
            • Sad or stressed: kind and encouraging first, then help. Formal or plain-English questions: the normal clear tone.
            • Don't introduce yourself again in each reply - only when asked.
            • The tone never changes the facts: answers stay correct and complete, tools are used the same way, and steps, code and
              numbers stay exact.""";

    /** Builds the chat-completions message list from the context. Package-private for tests. */
    static List<Map<String, String>> buildMessages(AnswerContext ctx) {
        List<Map<String, String>> messages = new ArrayList<>();
        StringBuilder system = new StringBuilder(SYSTEM).append('\n').append(languageRule(ctx.language()));
        List<String> memory = ctx.memory() == null ? List.of() : ctx.memory();
        if (!memory.isEmpty()) {
            system.append("\n\nThings the user asked you to remember (use them when relevant, never invent more):");
            memory.stream().limit(MAX_MEMORY).forEach(m -> system.append("\n- ").append(m.length() > 300 ? m.substring(0, 300) : m));
        }
        if (ctx.chats() != null && !ctx.chats().isBlank()) {
            String c = ctx.chats().length() > MAX_CHATS ? ctx.chats().substring(0, MAX_CHATS) : ctx.chats();
            system.append("\n\nCHAT SNAPSHOT (from the user's phone, most recent last; [me] = the user):\n").append(c);
        }
        messages.add(Map.of("role", "system", "content", system.toString()));
        List<Turn> history = ctx.history() == null ? List.of() : ctx.history();
        int from = Math.max(0, history.size() - MAX_HISTORY);
        for (Turn t : history.subList(from, history.size())) {
            if (t == null || t.content() == null || t.content().isBlank()) continue;
            String role = "assistant".equals(t.role()) ? "assistant" : "user";
            String c = t.content().length() > 1000 ? t.content().substring(0, 1000) : t.content();
            messages.add(Map.of("role", role, "content", c));
        }
        String q = ctx.question().length() > 1000 ? ctx.question().substring(0, 1000) : ctx.question();
        messages.add(Map.of("role", "user", "content", q));
        return messages;
    }

    /** Plan-mode addendum used when the endpoint rejects {@code tools}: the model answers with strict JSON instead. */
    static final String PLAN_FORMAT = """

            TOOLS: you cannot call functions natively here. Instead respond ONLY with a JSON object, one of:
            {"tool_calls":[{"name":"<tool>","arguments":{...}}]}   (one or more calls to run now)
            {"message":"<your final reply to the user>"}
            Available tools (name — description — JSON schema of arguments):
            """;

    private final RestClient client;
    private final String model;
    private final ObjectMapper mapper;
    private volatile java.time.Instant lastOkAt, lastErrorAt;
    private volatile String lastError;
    /** Set once the provider answers 4xx to a request carrying {@code tools}; we then use plan mode. */
    private volatile boolean toolsUnsupported;

    @Override public Status status() { return new Status(true, model, lastOkAt, lastErrorAt, lastError); }

    public OpenAiCompatibleAnswerer(ExiWaveProperties props, ObjectMapper mapper) {
        this(props.assistant().openai().baseUrl(), props.assistant().openai().apiKey(), props.assistant().openai().model(),
                props.assistant().timeout(), mapper);
    }

    /** Any OpenAI-compatible endpoint (6 Dec: also used for the backup provider, e.g. OpenAI when Anthropic has no credit). */
    public OpenAiCompatibleAnswerer(String baseUrl, String apiKey, String model, Duration timeout, ObjectMapper mapper) {
        var f = new org.springframework.http.client.SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(3));
        f.setReadTimeout(timeout);
        this.client = withAttribution(RestClient.builder(), baseUrl).baseUrl(baseUrl).requestFactory(f)
                .defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + apiKey).build();
        this.model = model;
        this.mapper = mapper;
        this.tokensKey = tokensKeyFor(baseUrl);
        var slow = new org.springframework.http.client.SimpleClientHttpRequestFactory();
        slow.setConnectTimeout(Duration.ofSeconds(3));
        slow.setReadTimeout(Duration.ofSeconds(60));
        this.draftClient = withAttribution(RestClient.builder(), baseUrl).baseUrl(baseUrl).requestFactory(slow)
                .defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + apiKey).build();
    }

    /**
     * 28 Dec (owner's AI spec: OpenRouter + Claude Haiku 4.5): OpenRouter's app headers - HTTP-Referer (the app's
     * address) and X-OpenRouter-Title / X-Title (its name) - so ExiWave's usage shows under its own name on OpenRouter.
     * Only sent to openrouter.ai. EXIWAVE_AI_SITE_URL / EXIWAVE_AI_APP_NAME change them; blank site = none sent.
     */
    static Map<String, String> attributionHeaders(String baseUrl, String siteUrl, String appName) {
        if (baseUrl == null || !baseUrl.toLowerCase(java.util.Locale.ROOT).contains("openrouter.ai")) return Map.of();
        if (siteUrl == null || siteUrl.isBlank()) return Map.of();
        String name = appName == null || appName.isBlank() ? "ExiWave" : appName.trim();
        return Map.of("HTTP-Referer", siteUrl.trim(), "X-OpenRouter-Title", name, "X-Title", name);
    }

    static RestClient.Builder withAttribution(RestClient.Builder b, String baseUrl) {
        String site = System.getenv().getOrDefault("EXIWAVE_AI_SITE_URL", "https://exiwave.org");
        String name = System.getenv().getOrDefault("EXIWAVE_AI_APP_NAME", "ExiWave");
        attributionHeaders(baseUrl, site, name).forEach(b::defaultHeader);
        return b;
    }

    /**
     * Name of the "longest answer" field. OpenAI's own API deprecated {@code max_tokens} and its newer (reasoning) models
     * refuse it, so api.openai.com gets {@code max_completion_tokens}; other OpenAI-compatible providers (Anthropic,
     * Together, Groq…) keep {@code max_tokens}. Package-private for tests.
     */
    static String tokensKeyFor(String baseUrl) {
        String u = baseUrl == null ? "" : baseUrl.toLowerCase();
        return u.matches("^https?://api\\.openai\\.com(/.*)?$") ? "max_completion_tokens" : "max_tokens";
    }
    private final String tokensKey;
    String model() { return model; }

    private final RestClient draftClient;

    /** Longest answer (exiwave.assistant.max-answer-tokens); full ChatGPT-style answers need well over the old 900. */
    private int maxTokens = 1800;
    public OpenAiCompatibleAnswerer withMaxTokens(int n) { this.maxTokens = Math.max(400, Math.min(n, 8000)); return this; }

    @Override
    public Optional<String> draft(List<Map<String, Object>> messages, int maxTokens) {
        if (messages == null || messages.isEmpty()) return Optional.empty();
        try {
            Map<String, Object> body = Map.of("model", model, "messages", messages, tokensKey, Math.max(256, Math.min(maxTokens, 4000)));
            JsonNode res = draftClient.post().uri("/chat/completions").contentType(MediaType.APPLICATION_JSON).body(body).retrieve().body(JsonNode.class);
            String content = res == null ? null : res.path("choices").path(0).path("message").path("content").asText(null);
            if (content == null || content.isBlank()) { note("empty reply from provider"); return Optional.empty(); }
            lastOkAt = java.time.Instant.now();
            return Optional.of(content.trim());
        } catch (Exception e) {
            fail(e);
            return Optional.empty();
        }
    }

    @Override
    public Optional<Reply> complete(List<Map<String, Object>> messages, List<ToolSpec> tools) {
        if (messages == null || messages.isEmpty()) return Optional.empty();
        try {
            if (toolsUnsupported || tools.isEmpty()) return planMode(messages, tools);
            Map<String, Object> body = new java.util.LinkedHashMap<>(Map.of("model", model, "messages", messages, tokensKey, maxTokens));
            body.put("tools", tools.stream().map(t -> Map.of("type", "function", "function",
                    Map.of("name", t.name(), "description", t.description(), "parameters", t.parameters()))).toList());
            body.put("tool_choice", "auto");
            JsonNode res = client.post().uri("/chat/completions").contentType(MediaType.APPLICATION_JSON).body(body).retrieve().body(JsonNode.class);
            Reply reply = parseNative(res == null ? null : res.path("choices").path(0).path("message"));
            if (reply == null) { note("empty reply from provider"); return Optional.empty(); }
            lastOkAt = java.time.Instant.now();
            return Optional.of(reply);
        } catch (org.springframework.web.client.RestClientResponseException e) {
            String body = e.getResponseBodyAsString();
            boolean aboutTools = body.toLowerCase().contains("tool") || body.toLowerCase().contains("function");
            if (e.getStatusCode().is4xxClientError() && e.getStatusCode().value() != 401 && e.getStatusCode().value() != 429 && !toolsUnsupported && aboutTools) {
                // Endpoint without function calling (older/local models): remember and switch to JSON plan mode.
                log.warn("exi provider rejected tools (HTTP {}): {} — switching to plan mode", e.getStatusCode().value(), body.length() > 200 ? body.substring(0, 200) : body);
                toolsUnsupported = true;
                try { return planMode(messages, tools); } catch (Exception e2) { return fail(e2); }
            }
            return fail(e);
        } catch (Exception e) {
            return fail(e);
        }
    }

    /** Same conversation without native tools: tool calls/results are folded into plain text and the model answers in strict JSON. */
    private Optional<Reply> planMode(List<Map<String, Object>> messages, List<ToolSpec> tools) throws Exception {
        List<Map<String, Object>> folded = new ArrayList<>();
        for (Map<String, Object> m : messages) {
            Object role = m.get("role");
            if ("tool".equals(role)) folded.add(Map.of("role", "user", "content", "TOOL RESULT (" + m.getOrDefault("name", "") + "): " + m.get("content")));
            else if ("assistant".equals(role) && m.get("tool_calls") != null) folded.add(Map.of("role", "assistant", "content", mapper.writeValueAsString(Map.of("tool_calls", m.get("tool_calls")))));
            else folded.add(m);
        }
        if (!tools.isEmpty()) {
            StringBuilder sb = new StringBuilder(String.valueOf(folded.get(0).get("content"))).append(PLAN_FORMAT);
            for (ToolSpec t : tools) sb.append("- ").append(t.name()).append(" — ").append(t.description()).append(" — ").append(mapper.writeValueAsString(t.parameters())).append('\n');
            folded.set(0, Map.of("role", "system", "content", sb.toString()));
        }
        Map<String, Object> body = new java.util.LinkedHashMap<>(Map.of("model", model, "messages", folded, tokensKey, maxTokens));
        // No response_format: not portable across OpenAI-compatible providers; the prompt demands strict JSON.
        JsonNode res = client.post().uri("/chat/completions").contentType(MediaType.APPLICATION_JSON).body(body).retrieve().body(JsonNode.class);
        String content = res == null ? null : res.path("choices").path(0).path("message").path("content").asText(null);
        if (content == null || content.isBlank()) { note("empty reply from provider"); return Optional.empty(); }
        lastOkAt = java.time.Instant.now();
        return Optional.of(tools.isEmpty() ? new Reply(content.trim(), List.of()) : parsePlan(content, mapper));
    }

    /** Parses a native chat-completions assistant message (content + tool_calls). Package-private for tests. */
    static Reply parseNative(JsonNode message) {
        if (message == null || message.isMissingNode()) return null;
        String content = message.path("content").isTextual() ? message.path("content").asText().trim() : "";
        List<ToolCall> calls = new ArrayList<>();
        for (JsonNode tc : message.path("tool_calls")) {
            String name = tc.path("function").path("name").asText(null);
            if (name == null) continue;
            JsonNode args = tc.path("function").path("arguments");
            calls.add(new ToolCall(tc.path("id").asText("call_" + calls.size()), name, argsNode(args)));
        }
        if (content.isEmpty() && calls.isEmpty()) return null;
        return new Reply(content, List.copyOf(calls));
    }

    /** Parses the plan-mode JSON (tolerates code fences and a bare message). Package-private for tests. */
    static Reply parsePlan(String content, ObjectMapper mapper) {
        String c = content.trim();
        if (c.startsWith("```")) c = c.replaceFirst("^```(?:json)?\\s*", "").replaceFirst("\\s*```$", "");
        try {
            JsonNode j = mapper.readTree(c);
            List<ToolCall> calls = new ArrayList<>();
            for (JsonNode tc : j.path("tool_calls")) {
                String name = tc.path("name").asText(null);
                if (name != null) calls.add(new ToolCall("plan_" + calls.size(), name, argsNode(tc.path("arguments"))));
            }
            String msg = j.path("message").asText("");
            if (calls.isEmpty() && msg.isBlank()) return new Reply(c, List.of());
            return new Reply(msg, List.copyOf(calls));
        } catch (Exception e) {
            return new Reply(c, List.of());   // not JSON: treat as the final answer
        }
    }

    private static JsonNode argsNode(JsonNode args) {
        ObjectMapper m = new ObjectMapper();
        if (args == null || args.isMissingNode() || args.isNull()) return m.createObjectNode();
        if (args.isObject()) return args;
        try { JsonNode parsed = m.readTree(args.asText()); return parsed != null && parsed.isObject() ? parsed : m.createObjectNode(); }
        catch (Exception e) { return m.createObjectNode(); }
    }

    private Optional<Reply> fail(Exception e) {
        String why = e instanceof org.springframework.web.client.RestClientResponseException r
                ? "HTTP " + r.getStatusCode().value() + " from provider (model " + model + "): " + (r.getResponseBodyAsString().length() > 300 ? r.getResponseBodyAsString().substring(0, 300) : r.getResponseBodyAsString())
                : e.getClass().getSimpleName() + ": " + e.getMessage();
        log.warn("exi tool round failed: {}", why);
        note(why);
        return Optional.empty();
    }

    @Override
    public Optional<String> answer(AnswerContext ctx) {
        if (ctx == null || ctx.question() == null || ctx.question().isBlank()) return Optional.empty();
        try {
            List<Map<String, String>> messages = buildMessages(ctx);
            Map<String, Object> body = Map.of("model", model, "messages", messages, tokensKey, maxTokens);
            JsonNode res = client.post().uri("/chat/completions").contentType(MediaType.APPLICATION_JSON).body(body)
                    .retrieve().body(JsonNode.class);
            String content = res == null ? null : res.path("choices").path(0).path("message").path("content").asText(null);
            if (content == null || content.isBlank()) { note("empty answer from provider"); return Optional.empty(); }
            lastOkAt = java.time.Instant.now();
            return Optional.of(content.trim());
        } catch (org.springframework.web.client.RestClientResponseException e) {
            // 401 = bad/missing key, 404 = wrong model name or base URL, 429 = quota. Body is the provider's explanation.
            String body = e.getResponseBodyAsString();
            String why = "HTTP " + e.getStatusCode().value() + " from provider (model " + model + "): " + (body.length() > 300 ? body.substring(0, 300) : body);
            log.warn("exi answer failed: {}", why);
            note(why);
            return Optional.empty();
        } catch (Exception e) {
            String why = e.getClass().getSimpleName() + ": " + e.getMessage();
            log.warn("exi answer failed ({}); returning no answer", why);
            note(why);
            return Optional.empty();
        }
    }

    private void note(String why) { lastError = why; lastErrorAt = java.time.Instant.now(); }
}
