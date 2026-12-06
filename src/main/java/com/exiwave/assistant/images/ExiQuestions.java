package com.exiwave.assistant.images;

import com.exiwave.assistant.AssistantService.Result;
import com.exiwave.assistant.AssistantService.Status;
import io.micrometer.core.instrument.MeterRegistry;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Daily Exi question allowance per account (default 20; exiwave.assistant.daily-question-limit, 0 = no limit).
 * A new day starts at midnight in {@code zone}. Picture requests count as questions too. When the allowance is
 * used up Exi answers politely and explains, step by step, how to ask in another app meanwhile.
 */
public class ExiQuestions {
    static final String KIND = "question";
    public record Allowance(int limit, int used, int remaining) {}

    private final QuotaStore quota;
    private final MeterRegistry metrics;
    private final Clock clock;
    private final int limit;
    private final ZoneId zone;

    public ExiQuestions(QuotaStore quota, MeterRegistry metrics, Clock clock, int limit, ZoneId zone) {
        this.quota = quota;
        this.metrics = metrics;
        this.clock = clock;
        this.limit = Math.max(0, limit);
        this.zone = zone;
    }

    public boolean limited() { return limit > 0; }
    LocalDate today() { return LocalDate.now(clock.withZone(zone)); }

    /** Take one question; empty = go ahead, otherwise the polite "come back tomorrow" answer. */
    public Optional<Result> take(UUID userId, String language) { return limited() ? take(userId, language, limit) : Optional.empty(); }

    /** 6 Dec: the same with this person's own daily limit (ExiAccess: beta, owner grants). */
    public Optional<Result> take(UUID userId, String language, int personalLimit) {
        if (personalLimit <= 0) return Optional.empty();
        if (quota.reserve(userId, KIND, today(), personalLimit)) return Optional.empty();
        metrics.counter("exiwave.assistant.question.limit").increment();
        return Optional.of(new Result(Status.UNSUPPORTED, "exi.limit", message(language, personalLimit), Map.of("reason", "daily_limit", "limit", personalLimit, "remaining", 0), null));
    }

    /** The question couldn't be answered (Exi unreachable): it doesn't count. */
    public void giveBack(UUID userId) { quota.refund(userId, KIND, today()); }

    public Allowance allowance(UUID userId) { return limited() ? allowance(userId, limit) : new Allowance(0, 0, 0); }

    /** {@code personalLimit} 0 = no limit (shown as 0/0/0, as before). */
    public Allowance allowance(UUID userId, int personalLimit) {
        if (personalLimit <= 0) return new Allowance(0, 0, 0);
        int used = Math.min(personalLimit, quota.used(userId, KIND, today()));
        return new Allowance(personalLimit, used, personalLimit - used);
    }

    String message(String language) { return message(language, limit); }

    String message(String language, int personalLimit) {
        String c = language == null ? "en" : language.toLowerCase();
        String n = String.valueOf(personalLimit);
        if (c.startsWith("hi")) return ("माफ़ कीजिए, आपने आज के सभी " + n + " Exi सवाल इस्तेमाल कर लिए हैं। कल फिर " + n + " सवाल मिलेंगे।\n\n"
                + "तब तक आप किसी दूसरे ऐप में पूछ सकते हैं:\n1. ChatGPT, Google Gemini या Microsoft Copilot खोलें (ऐप या वेबसाइट)।\n2. अगर कहे तो साइन इन करें।\n"
                + "3. अपना सवाल वैसे ही लिखें जैसे Exi से पूछते और भेजें।\n4. जवाब कॉपी करना हो तो उसे दबाकर रखें और Copy चुनें।");
        if (c.startsWith("te")) return ("క్షమించండి, ఈరోజు మీ " + n + " Exi ప్రశ్నలన్నీ వాడేశారు. రేపు మళ్లీ " + n + " ప్రశ్నలు వస్తాయి.\n\n"
                + "అప్పటి వరకు వేరే యాప్‌లో అడగవచ్చు:\n1. ChatGPT, Google Gemini లేదా Microsoft Copilot తెరవండి (యాప్ లేదా వెబ్‌సైట్).\n2. అడిగితే సైన్ ఇన్ చేయండి.\n"
                + "3. Exiని అడిగినట్లే మీ ప్రశ్న టైప్ చేసి పంపండి.\n4. సమాధానం కాపీ చేయాలంటే దాన్ని నొక్కి పట్టుకుని Copy ఎంచుకోండి.");
        if (c.startsWith("ta")) return ("மன்னிக்கவும், இன்றைய " + n + " Exi கேள்விகளையும் பயன்படுத்திவிட்டீர்கள். நாளை மீண்டும் " + n + " கேள்விகள் கிடைக்கும்.\n\n"
                + "அதுவரை வேறு ஆப்பில் கேட்கலாம்:\n1. ChatGPT, Google Gemini அல்லது Microsoft Copilot-ஐத் திறக்கவும் (ஆப் அல்லது இணையதளம்).\n2. கேட்டால் உள்நுழையவும்.\n"
                + "3. Exi-யிடம் கேட்பது போலவே உங்கள் கேள்வியை டைப் செய்து அனுப்பவும்.\n4. பதிலை நகலெடுக்க, அதை அழுத்திப் பிடித்து Copy-ஐத் தேர்ந்தெடுக்கவும்.");
        return "Sorry, you've used all " + n + " of today's Exi questions. You'll get " + n + " more tomorrow.\n\n"
                + "Meanwhile you can ask in another app:\n1. Open ChatGPT, Google Gemini or Microsoft Copilot (the app or the website).\n2. Sign in if it asks you to.\n"
                + "3. Type your question just as you'd ask Exi, and send it.\n4. To copy the answer, press and hold it and choose Copy.";
    }

    public void erase(UUID userId) { quota.delete(userId); }
}
