package com.exiwave.privacy;

/** The two independently controlled communication channels. */
/**
 * What a sender is trying to do. VIDEO_CALL is a refinement of CALL: it is authorized like a call
 * first, then any VIDEO_CALL-specific per-person rule can further restrict it (e.g. "this person may
 * call me but only voice", or "video only 6–9pm").
 */
public enum Channel { CALL, MESSAGE, VIDEO_CALL;
    public boolean isCall() { return this == CALL || this == VIDEO_CALL; }
}
