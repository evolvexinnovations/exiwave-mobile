package com.exiwave.assistant;

import com.exiwave.assistant.images.QuotaStore;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.UUID;

/**
 * 29 Dec (owner: "least billing but effective, based on the question"): hard questions go to the bigger model
 * (EXIWAVE_AI_BIG_MODEL, see {@link QuestionRouter}) at most {@code perUserDaily} times per account per day
 * (EXIWAVE_AI_BIG_DAILY_PER_USER, default 5; 0 = no cap). After that, hard questions are still answered, by the usual
 * small model - so the dear model's cost per person per day has a ceiling. A new day starts at midnight in the quota
 * zone (Asia/Kolkata), like the 20 questions.
 *
 * The route is chosen deep inside the answerer, which doesn't know who is asking, so the decision for the current
 * question is held for this request's thread ({@link #open} … {@link #close}). Outside a question (e.g. drafting a
 * workflow) nothing is held and the old behaviour stays: hard → big.
 */
public class BigModelBudget {
    static final String KIND = "big";
    private static final ThreadLocal<Boolean> ALLOWED = new ThreadLocal<>();

    private final QuotaStore quota;
    private final Clock clock;
    private final ZoneId zone;
    private final int perUserDaily;
    private final boolean bigModelOn;

    public BigModelBudget(QuotaStore quota, Clock clock, ZoneId zone, int perUserDaily, boolean bigModelOn) {
        this.quota = quota;
        this.clock = clock;
        this.zone = zone;
        this.perUserDaily = Math.max(0, perUserDaily);
        this.bigModelOn = bigModelOn;
    }

    /** Decide for this question: a hard one takes one of today's big-model turns, if any are left. */
    public void open(UUID userId, String question) {
        ALLOWED.remove();
        if (!bigModelOn || perUserDaily == 0 || userId == null || !QuestionRouter.isHard(question)) return;
        ALLOWED.set(quota.reserve(userId, KIND, LocalDate.now(clock.withZone(zone)), perUserDaily));
    }

    public void close() { ALLOWED.remove(); }

    /** May this question use the big model? (No decision held = yes, as before.) */
    static boolean allowed() { return !Boolean.FALSE.equals(ALLOWED.get()); }

    public int perUserDaily() { return perUserDaily; }
}
