package com.exiwave.assistant.images;

import com.exiwave.assistant.AssistantService.Result;
import com.exiwave.assistant.AssistantService.Status;
import com.exiwave.common.ratelimit.RateLimiter;
import io.micrometer.core.instrument.MeterRegistry;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Exi image creation: a prompt → one image from a low-cost model, limited per account (default 10 a day;
 * {@code quota-period}: day | month | total). The image goes back to the phone in the answer and is
 * not kept on the server; only the count is stored. When an image can't be made (not set up, allowance used,
 * provider failed, or a request that isn't allowed) Exi answers politely and, where it helps, explains step by
 * step how to make it in another app.
 */
public class ExiImages {
    public enum Period { DAY, MONTH, TOTAL }
    static final String KIND = "image";
    /** {@code zone}: whose midnight starts a new day (the app's users are in India by default). */
    public record Settings(int limit, Period period, java.time.ZoneId zone) {
        public Settings(int limit, Period period) { this(limit, period, java.time.ZoneId.of("Asia/Kolkata")); }
    }
    public record Quota(boolean enabled, int limit, int used, int remaining, String period) {}

    static final int MAX_PROMPT = 1000;
    private static final LocalDate TOTAL = LocalDate.of(2000, 1, 1);

    private final ImageProvider provider;
    private final QuotaStore quota;
    private final RateLimiter rateLimiter;
    private final MeterRegistry metrics;
    private final Clock clock;
    private final Settings settings;

    public ExiImages(ImageProvider provider, QuotaStore quota, RateLimiter rateLimiter, MeterRegistry metrics, Clock clock, Settings settings) {
        this.provider = provider;
        this.quota = quota;
        this.rateLimiter = rateLimiter;
        this.metrics = metrics;
        this.clock = clock;
        this.settings = settings;
    }

    public boolean enabled() { return provider.enabled() && settings.limit() > 0; }

    /** 11 Dec: people with an UNLIMITED Exi grant make pictures without a limit (still 5 a minute, against abuse). */
    private java.util.function.Predicate<UUID> unlimited = u -> false;
    public void setUnlimited(java.util.function.Predicate<UUID> p) { this.unlimited = p == null ? u -> false : p; }
    private boolean unlimited(UUID userId) { try { return unlimited.test(userId); } catch (RuntimeException e) { return false; } }

    LocalDate period() { return period(settings.period(), settings.zone(), clock); }

    static LocalDate period(Period p, java.time.ZoneId zone, Clock clock) {
        LocalDate today = LocalDate.now(clock.withZone(zone));
        return switch (p) { case DAY -> today; case MONTH -> today.withDayOfMonth(1); case TOTAL -> TOTAL; };
    }

    public Quota quota(UUID userId) {
        if (unlimited(userId)) return new Quota(enabled(), settings.limit(), 0, settings.limit(), "unlimited");
        int used = Math.min(settings.limit(), quota.used(userId, KIND, period()));
        return new Quota(enabled(), settings.limit(), used, Math.max(0, settings.limit() - used), settings.period().name().toLowerCase());
    }

    // ------------------------------------------------------------------ recognising "draw me …"

    private static final Pattern ASK = Pattern.compile(
            "^\\s*(?:(?:hey\\s+)?exi[,!.\\s]+)?(?:(?:can|could|would)\\s+you\\s+|please\\s+|pls\\s+|i\\s+(?:want|need|would\\s+like)\\s+(?:you\\s+to\\s+)?)?"
                    + "(?:generate|create|make|draw|design|paint|sketch|produce|imagine)\\s+(?:me\\s+|us\\s+)?(?:an?\\s+|some\\s+|one\\s+|the\\s+)?"
                    + "(?:(?:ai|cartoon|realistic|cute|funny|anime|3d|hd|4k)\\s+)?"
                    + "(?:image|images|picture|pictures|pic|pics|photo|photos|drawing|illustration|artwork|art|painting|wallpaper|poster|logo|sticker|avatar)"
                    + "(?:\\s+(?:of|showing|with|for|about|that\\s+shows|where))?\\s*[:,-]?\\s*(.*)$",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

    /** "draw a picture of a cat on the moon" → "a cat on the moon"; empty when it isn't an image request. */
    public static Optional<String> imageRequest(String text) {
        if (text == null) return Optional.empty();
        Matcher m = ASK.matcher(text.trim());
        if (!m.matches()) return Optional.empty();
        String what = m.group(1).trim().replaceAll("[?.!]+$", "").replaceAll("^please\\s+", "").trim();
        return Optional.of(what);
    }

    // ------------------------------------------------------------------ what can't be drawn

    private static final Pattern NOT_ALLOWED = Pattern.compile(
            "\\b(nude|nudes|naked|nsfw|porn\\w*|sex|sexy|sexual\\w*|erotic\\w*|explicit|topless|lingerie|undress\\w*|xxx|gore|gory|behead\\w*|dismember\\w*|"
                    + "suicide|self[- ]harm|child\\s+abuse|terroris\\w*|swastika)\\b",
            Pattern.CASE_INSENSITIVE);

    static boolean notAllowed(String prompt) { return NOT_ALLOWED.matcher(prompt).find(); }

    // ------------------------------------------------------------------ generation

    /** One image for this account, or a polite answer saying why not (with steps to do it elsewhere). */
    public Result generate(UUID userId, String rawPrompt, String language) {
        Lang l = Lang.of(language);
        String prompt = rawPrompt == null ? "" : rawPrompt.trim();
        if (prompt.length() > MAX_PROMPT) prompt = prompt.substring(0, MAX_PROMPT);
        if (prompt.isEmpty()) return new Result(Status.NEEDS_CLARIFICATION, "image.generate", l.whatToDraw, Map.of(), null);
        if (notAllowed(prompt)) {
            metrics.counter("exiwave.assistant.image", "outcome", "refused").increment();
            return new Result(Status.UNSUPPORTED, "image.generate", l.refused, Map.of("reason", "not_allowed"), null);
        }
        if (!enabled()) {
            metrics.counter("exiwave.assistant.image", "outcome", "disabled").increment();
            return new Result(Status.UNSUPPORTED, "image.generate", l.notSetUp + "\n\n" + l.steps(prompt), Map.of("reason", "not_configured"), null);
        }
        rateLimiter.check("exi:image:" + userId, 5, Duration.ofMinutes(1));
        LocalDate p = period();
        boolean free = unlimited(userId);
        if (!free && !quota.reserve(userId, KIND, p, settings.limit())) {
            metrics.counter("exiwave.assistant.image", "outcome", "quota").increment();
            String used = settings.period() == Period.DAY ? l.usedAllDay : settings.period() == Period.MONTH ? l.usedAllMonth : l.usedAll;
            return new Result(Status.UNSUPPORTED, "image.generate", used.replace("{limit}", String.valueOf(settings.limit())) + "\n\n" + l.steps(prompt),
                    Map.of("reason", "quota", "limit", settings.limit(), "remaining", 0), null);
        }
        Optional<ImageProvider.Image> img = provider.generate(prompt);
        if (img.isEmpty()) {
            if (!free) quota.refund(userId, KIND, p);   // a failed attempt doesn't count
            metrics.counter("exiwave.assistant.image", "outcome", "failed").increment();
            return new Result(Status.FAILED, "image.generate", l.failed + "\n\n" + l.steps(prompt), Map.of("reason", "provider_failed"), null);
        }
        metrics.counter("exiwave.assistant.image", "outcome", "ok").increment();
        Quota q = quota(userId);
        String msg = free ? firstSentence(l.done) : q.remaining() == 0 ? l.lastOne.replace("{limit}", String.valueOf(q.limit()))
                : l.done.replace("{left}", String.valueOf(q.remaining())).replace("{limit}", String.valueOf(q.limit()));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("imageBase64", Base64.getEncoder().encodeToString(img.get().bytes()));
        data.put("mime", img.get().mime());
        data.put("prompt", prompt);
        data.put("remaining", q.remaining());
        data.put("limit", q.limit());
        if (free) data.put("unlimited", true);
        return new Result(Status.DONE, "image.generate", msg, data, null);
    }

    public void erase(UUID userId) { quota.delete(userId); }

    /** "Here's your image." from "Here's your image. You have {left} of {limit} images left." (any of the 4 languages). */
    static String firstSentence(String s) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^.*?[.।!](?=\\s|$)").matcher(s);
        return m.find() ? m.group() : s;
    }

    /** The day/month/total label for the quota endpoint. */
    public Settings settings() { return settings; }

    // ------------------------------------------------------------------ wording (app languages)

    record Lang(String whatToDraw, String refused, String notSetUp, String usedAll, String usedAllMonth, String usedAllDay, String failed, String done, String lastOne,
                String stepsHead, String step1, String step2, String step3, String step4, String step5) {
        String steps(String prompt) {
            String p = prompt.length() > 120 ? prompt.substring(0, 120) + "…" : prompt;
            return stepsHead + "\n1. " + step1 + "\n2. " + step2 + "\n3. " + step3.replace("{prompt}", p) + "\n4. " + step4 + "\n5. " + step5;
        }

        static Lang of(String code) {
            String c = code == null ? "en" : code.toLowerCase();
            if (c.startsWith("hi")) return HI;
            if (c.startsWith("te")) return TE;
            if (c.startsWith("ta")) return TA;
            return EN;
        }

        static final Lang EN = new Lang(
                "What should the image show? For example: \"a cat reading a book under a tree\".",
                "Sorry, I can't create that image because it may be harmful or inappropriate. I'm happy to make something else — try describing a different scene.",
                "Sorry, I can't create images right now — image creation isn't switched on yet.",
                "Sorry, you've used all {limit} of your free images in ExiWave.",
                "Sorry, you've used all {limit} of your images for this month in ExiWave. You'll get more next month.",
                "Sorry, you've used all {limit} of today's images in ExiWave. You'll get {limit} more tomorrow.",
                "Sorry, I couldn't create the image just now — the image service didn't answer. This attempt wasn't counted, so you can try again in a moment.",
                "Here's your image. You have {left} of {limit} images left.",
                "Here's your image. That was the last of your {limit} images.",
                "You can still make it in another app:",
                "Open ChatGPT, Google Gemini or Microsoft Copilot (the app or the website).",
                "Sign in if it asks you to.",
                "Type: \"Create an image of {prompt}\" and send it.",
                "Wait a few seconds, then tap the image and choose Download or Save.",
                "Back in ExiWave, open a chat, tap the attachment button and send the picture from your gallery.");
        static final Lang HI = new Lang(
                "तस्वीर में क्या दिखना चाहिए? जैसे: \"पेड़ के नीचे किताब पढ़ती बिल्ली\"।",
                "माफ़ कीजिए, मैं यह तस्वीर नहीं बना सकता क्योंकि यह नुकसानदेह या अनुचित हो सकती है। कुछ और बनाने में खुशी होगी — कोई दूसरा दृश्य बताइए।",
                "माफ़ कीजिए, अभी मैं तस्वीरें नहीं बना सकता — तस्वीर बनाना अभी चालू नहीं है।",
                "माफ़ कीजिए, आपने ExiWave में अपनी सभी {limit} मुफ़्त तस्वीरें इस्तेमाल कर ली हैं।",
                "माफ़ कीजिए, आपने इस महीने की सभी {limit} तस्वीरें इस्तेमाल कर ली हैं। अगले महीने और मिलेंगी।",
                "माफ़ कीजिए, आपने आज की सभी {limit} तस्वीरें इस्तेमाल कर ली हैं। कल फिर {limit} मिलेंगी।",
                "माफ़ कीजिए, अभी तस्वीर नहीं बन पाई — तस्वीर सेवा ने जवाब नहीं दिया। यह कोशिश गिनी नहीं गई, थोड़ी देर में फिर कोशिश करें।",
                "यह रही आपकी तस्वीर। आपके पास {limit} में से {left} तस्वीरें बाकी हैं।",
                "यह रही आपकी तस्वीर। यह आपकी {limit} तस्वीरों में से आखिरी थी।",
                "आप इसे किसी दूसरे ऐप में बना सकते हैं:",
                "ChatGPT, Google Gemini या Microsoft Copilot खोलें (ऐप या वेबसाइट)।",
                "अगर कहे तो साइन इन करें।",
                "लिखें: \"Create an image of {prompt}\" और भेजें।",
                "कुछ सेकंड रुकें, फिर तस्वीर पर टैप करके Download या Save चुनें।",
                "ExiWave में वापस आकर चैट खोलें, अटैचमेंट बटन दबाएँ और गैलरी से तस्वीर भेजें।");
        static final Lang TE = new Lang(
                "చిత్రంలో ఏమి ఉండాలి? ఉదా: \"చెట్టు కింద పుస్తకం చదువుతున్న పిల్లి\".",
                "క్షమించండి, ఈ చిత్రం హానికరం లేదా అనుచితం కావచ్చు కాబట్టి నేను దీన్ని చేయలేను. వేరేది చేయడానికి సంతోషం — మరో దృశ్యం చెప్పండి.",
                "క్షమించండి, ప్రస్తుతం నేను చిత్రాలు చేయలేను — చిత్రాల సృష్టి ఇంకా ఆన్ కాలేదు.",
                "క్షమించండి, ExiWaveలో మీ {limit} ఉచిత చిత్రాలన్నీ వాడేశారు.",
                "క్షమించండి, ఈ నెల మీ {limit} చిత్రాలన్నీ వాడేశారు. వచ్చే నెల మళ్లీ వస్తాయి.",
                "క్షమించండి, ఈరోజు మీ {limit} చిత్రాలన్నీ వాడేశారు. రేపు మళ్లీ {limit} వస్తాయి.",
                "క్షమించండి, ఇప్పుడు చిత్రం చేయలేకపోయాను — చిత్ర సేవ స్పందించలేదు. ఈ ప్రయత్నం లెక్కలోకి రాదు, కాసేపట్లో మళ్లీ ప్రయత్నించండి.",
                "ఇదిగో మీ చిత్రం. మీకు {limit}లో {left} చిత్రాలు మిగిలాయి.",
                "ఇదిగో మీ చిత్రం. ఇది మీ {limit} చిత్రాల్లో చివరిది.",
                "మీరు దీన్ని వేరే యాప్‌లో చేయవచ్చు:",
                "ChatGPT, Google Gemini లేదా Microsoft Copilot తెరవండి (యాప్ లేదా వెబ్‌సైట్).",
                "అడిగితే సైన్ ఇన్ చేయండి.",
                "ఇలా టైప్ చేయండి: \"Create an image of {prompt}\" మరియు పంపండి.",
                "కొన్ని సెకన్లు ఆగి, చిత్రంపై ట్యాప్ చేసి Download లేదా Save ఎంచుకోండి.",
                "ExiWaveకి తిరిగి వచ్చి చాట్ తెరిచి, అటాచ్‌మెంట్ బటన్ నొక్కి గ్యాలరీ నుండి చిత్రం పంపండి.");
        static final Lang TA = new Lang(
                "படத்தில் என்ன இருக்க வேண்டும்? உதா: \"மரத்தடியில் புத்தகம் படிக்கும் பூனை\".",
                "மன்னிக்கவும், இந்தப் படம் தீங்கானதாக அல்லது பொருத்தமற்றதாக இருக்கலாம் என்பதால் என்னால் உருவாக்க முடியாது. வேறொன்றை உருவாக்க மகிழ்ச்சி — வேறு காட்சியைச் சொல்லுங்கள்.",
                "மன்னிக்கவும், இப்போது என்னால் படங்களை உருவாக்க முடியாது — பட உருவாக்கம் இன்னும் இயக்கப்படவில்லை.",
                "மன்னிக்கவும், ExiWave-இல் உங்கள் {limit} இலவசப் படங்களையும் பயன்படுத்திவிட்டீர்கள்.",
                "மன்னிக்கவும், இந்த மாதத்துக்கான உங்கள் {limit} படங்களையும் பயன்படுத்திவிட்டீர்கள். அடுத்த மாதம் மேலும் கிடைக்கும்.",
                "மன்னிக்கவும், இன்றைய {limit} படங்களையும் பயன்படுத்திவிட்டீர்கள். நாளை மீண்டும் {limit} கிடைக்கும்.",
                "மன்னிக்கவும், இப்போது படத்தை உருவாக்க முடியவில்லை — பட சேவை பதிலளிக்கவில்லை. இந்த முயற்சி கணக்கில் சேராது, சிறிது நேரம் கழித்து மீண்டும் முயலுங்கள்.",
                "இதோ உங்கள் படம். உங்களிடம் {limit}-இல் {left} படங்கள் மீதமுள்ளன.",
                "இதோ உங்கள் படம். இது உங்கள் {limit} படங்களில் கடைசி.",
                "வேறு ஆப்பில் இதை உருவாக்கலாம்:",
                "ChatGPT, Google Gemini அல்லது Microsoft Copilot-ஐத் திறக்கவும் (ஆப் அல்லது இணையதளம்).",
                "கேட்டால் உள்நுழையவும்.",
                "இப்படி டைப் செய்யவும்: \"Create an image of {prompt}\" பிறகு அனுப்பவும்.",
                "சில வினாடிகள் காத்திருந்து, படத்தைத் தட்டி Download அல்லது Save-ஐத் தேர்ந்தெடுக்கவும்.",
                "ExiWave-க்குத் திரும்பி ஒரு அரட்டையைத் திறந்து, இணைப்பு பொத்தானைத் தட்டி கேலரியிலிருந்து படத்தை அனுப்பவும்.");
    }
}
