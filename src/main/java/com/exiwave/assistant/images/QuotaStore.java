package com.exiwave.assistant.images;

import java.time.LocalDate;
import java.util.UUID;

/**
 * Per-account Exi allowances (pictures, questions). {@code kind} names the allowance ("image", "question");
 * {@code period} is the first day of the counting period (the day itself for daily limits, a fixed date for "total").
 */
public interface QuotaStore {
    /** Atomically take one from the allowance; false when none is left. */
    boolean reserve(UUID userId, String kind, LocalDate period, int limit);

    /** Give one back (the work failed after reserving). */
    void refund(UUID userId, String kind, LocalDate period);

    /** Used in this period. */
    int used(UUID userId, String kind, LocalDate period);

    void delete(UUID userId);
}
