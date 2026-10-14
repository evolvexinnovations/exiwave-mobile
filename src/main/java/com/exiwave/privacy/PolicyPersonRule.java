package com.exiwave.privacy;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "policy_person_rule")
public class PolicyPersonRule {
    @Id
    private UUID id;
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    @Column(name = "subject_user_id", nullable = false)
    private UUID subjectUserId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 8)
    private Channel channel;
    @Column(nullable = false, length = 8)
    private String effect;          // ALLOW | DENY
    @Column(name = "bypass_schedule", nullable = false)
    private boolean bypassSchedule;
    @Column(name = "bypass_quiet_hours", nullable = false)
    private boolean bypassQuietHours;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected PolicyPersonRule() {}

    public PolicyPersonRule(UUID userId, UUID subjectUserId, Channel channel, Instant now) {
        this.id = UUID.randomUUID();
        this.userId = userId;
        this.subjectUserId = subjectUserId;
        this.channel = channel;
        this.effect = "ALLOW";
        this.createdAt = now;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public UUID getSubjectUserId() { return subjectUserId; }
    public Channel getChannel() { return channel; }
    public String getEffect() { return effect; }
    public boolean isAllow() { return "ALLOW".equals(effect); }
    public boolean isBypassSchedule() { return bypassSchedule; }
    public boolean isBypassQuietHours() { return bypassQuietHours; }

    public void set(boolean allow, boolean bypassSchedule, boolean bypassQuietHours) {
        this.effect = allow ? "ALLOW" : "DENY";
        this.bypassSchedule = allow && bypassSchedule;
        this.bypassQuietHours = allow && bypassQuietHours;
    }
}
