package com.exiwave.lists;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/**
 * Server-side reminder metadata: only what is needed to deliver a push at the right moment
 * (a short label, due instant, timezone). Notes and details stay on the device.
 */
@Entity
@Table(name = "reminder")
public class Reminder {
    @Id private UUID id;
    @Column(name = "owner_id", nullable = false) private UUID ownerId;
    @Column(name = "client_reminder_id", length = 64) private String clientReminderId;
    @Column(nullable = false, length = 200) private String label;
    @Column(name = "due_at", nullable = false) private Instant dueAt;
    @Column(nullable = false, length = 64) private String timezone;
    @Column(nullable = false, length = 12) private String state = "SCHEDULED";
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Column(name = "fired_at") private Instant firedAt;

    protected Reminder() {}
    public Reminder(UUID ownerId, String clientReminderId, String label, Instant dueAt, String timezone, Instant now) {
        this.id = UUID.randomUUID(); this.ownerId = ownerId; this.clientReminderId = clientReminderId; this.label = label; this.dueAt = dueAt;
        this.timezone = timezone; this.createdAt = now; this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getOwnerId() { return ownerId; }
    public String getClientReminderId() { return clientReminderId; }
    public String getLabel() { return label; }
    public Instant getDueAt() { return dueAt; }
    public String getTimezone() { return timezone; }
    public String getState() { return state; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Instant getFiredAt() { return firedAt; }
    public void update(String label, Instant dueAt, String timezone, Instant now) {
        if (label != null) this.label = label;
        if (dueAt != null) this.dueAt = dueAt;
        if (timezone != null) this.timezone = timezone;
        this.state = "SCHEDULED"; this.firedAt = null; this.updatedAt = now;
    }
    public void cancel(Instant now) { this.state = "CANCELLED"; this.updatedAt = now; }
    public void fired(Instant now) { this.state = "FIRED"; this.firedAt = now; this.updatedAt = now; }
}
