package com.exiwave.privacy;

import jakarta.persistence.*;

import java.time.Instant;
import java.time.LocalTime;
import java.util.UUID;

@Entity
@Table(name = "communication_policy")
public class CommunicationPolicy {
    @Id
    @Column(name = "user_id")
    private UUID userId;
    @Enumerated(EnumType.STRING) @Column(name = "call_base", nullable = false, length = 24)
    private BasePolicy callBase = BasePolicy.EVERYONE; // WhatsApp-style default: anyone can call; users restrict in Privacy
    @Enumerated(EnumType.STRING) @Column(name = "message_base", nullable = false, length = 24)
    private BasePolicy messageBase = BasePolicy.EVERYONE;
    @Column(name = "unknown_contact_mode", nullable = false, length = 16)
    private String unknownContactMode = "ALLOW";
    @Column(name = "call_schedule_enabled", nullable = false)
    private boolean callScheduleEnabled;
    @Column(name = "message_schedule_enabled", nullable = false)
    private boolean messageScheduleEnabled;
    @Column(name = "quiet_hours_enabled", nullable = false)
    private boolean quietHoursEnabled;
    @Column(name = "quiet_start")
    private LocalTime quietStart;
    @Column(name = "quiet_end")
    private LocalTime quietEnd;
    @Column(name = "dnd_enabled", nullable = false)
    private boolean dndEnabled;
    @Column(name = "dnd_until")
    private Instant dndUntil;
    @Column(nullable = false, length = 64)
    private String timezone = "UTC";
    @Column(name = "read_receipts_enabled", nullable = false)
    private boolean readReceiptsEnabled = true;
    /** 12 Dec: Timer Rules - [start, end) periods during which 1:1 calls / messages are held off (null = none). */
    @Column(name = "call_timer_start") private Instant callTimerStart;
    @Column(name = "call_timer_end") private Instant callTimerEnd;
    @Column(name = "message_timer_start") private Instant messageTimerStart;
    @Column(name = "message_timer_end") private Instant messageTimerEnd;
    @Column(nullable = false)
    private long version = 1;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected CommunicationPolicy() {}

    public CommunicationPolicy(UUID userId, Instant now) {
        this.userId = userId;
        this.updatedAt = now;
    }

    public UUID getUserId() { return userId; }
    public BasePolicy getCallBase() { return callBase; }
    public BasePolicy getMessageBase() { return messageBase; }
    public String getUnknownContactMode() { return unknownContactMode; }
    public boolean isCallScheduleEnabled() { return callScheduleEnabled; }
    public boolean isMessageScheduleEnabled() { return messageScheduleEnabled; }
    public boolean isQuietHoursEnabled() { return quietHoursEnabled; }
    public LocalTime getQuietStart() { return quietStart; }
    public LocalTime getQuietEnd() { return quietEnd; }
    public boolean isDndEnabled() { return dndEnabled; }
    public Instant getDndUntil() { return dndUntil; }
    public String getTimezone() { return timezone; }
    public boolean isReadReceiptsEnabled() { return readReceiptsEnabled; }
    public long getVersion() { return version; }
    public Instant getCallTimerStart() { return callTimerStart; }
    public Instant getCallTimerEnd() { return callTimerEnd; }
    public Instant getMessageTimerStart() { return messageTimerStart; }
    public Instant getMessageTimerEnd() { return messageTimerEnd; }

    /** Sets (start and end non-null) or clears (both null) the Timer Rule of one channel. */
    public void setTimer(Channel channel, Instant start, Instant end, Instant now) {
        if (channel == Channel.CALL) { this.callTimerStart = start; this.callTimerEnd = end; }
        else if (channel == Channel.MESSAGE) { this.messageTimerStart = start; this.messageTimerEnd = end; }
        else throw new IllegalArgumentException("Timer rules exist for CALL and MESSAGE only");
        bump(now);
    }
    public Instant getUpdatedAt() { return updatedAt; }

    public void apply(BasePolicy callBase, BasePolicy messageBase, String unknownContactMode, Boolean callSched, Boolean msgSched,
                      Boolean quiet, LocalTime quietStart, LocalTime quietEnd, Boolean dnd, Instant dndUntil, String timezone,
                      Boolean readReceipts, Instant now) {
        if (callBase != null) this.callBase = callBase;
        if (messageBase != null) this.messageBase = messageBase;
        if (unknownContactMode != null) this.unknownContactMode = unknownContactMode;
        if (callSched != null) this.callScheduleEnabled = callSched;
        if (msgSched != null) this.messageScheduleEnabled = msgSched;
        if (quiet != null) this.quietHoursEnabled = quiet;
        if (quietStart != null) this.quietStart = quietStart;
        if (quietEnd != null) this.quietEnd = quietEnd;
        if (dnd != null) { this.dndEnabled = dnd; this.dndUntil = dnd ? dndUntil : null; }
        if (timezone != null) this.timezone = timezone;
        if (readReceipts != null) this.readReceiptsEnabled = readReceipts;
        bump(now);
    }

    public void bump(Instant now) {
        this.version++;
        this.updatedAt = now;
    }
}
