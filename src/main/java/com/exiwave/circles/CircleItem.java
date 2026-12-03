package com.exiwave.circles;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/**
 * Coordination content shared within a circle (an update, a task, an event). This is server-stored
 * plaintext by product decision: circles are shared planning surfaces, not private conversations.
 * Bounded in size and deleted with the circle or the account.
 */
@Entity
@Table(name = "circle_item")
public class CircleItem {
    @Id
    private UUID id;
    @Column(name = "circle_id", nullable = false)
    private UUID circleId;
    @Column(nullable = false, length = 12)
    private String type;            // UPDATE | TASK | EVENT
    @Column(nullable = false, length = 200)
    private String title;
    @Column(nullable = false, length = 2000)
    private String body = "";
    @Column(name = "starts_at") private Instant startsAt;
    @Column(name = "ends_at") private Instant endsAt;
    @Column(name = "due_at") private Instant dueAt;
    @Column(name = "assigned_to") private UUID assignedTo;
    @Column(name = "completed_at") private Instant completedAt;
    @Column(name = "created_by", nullable = false) private UUID createdBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Column(name = "deleted_at") private Instant deletedAt;
    @Column(name = "pinned_at") private Instant pinnedAt;
    @Version private long version;

    protected CircleItem() {}

    public CircleItem(UUID circleId, String type, String title, String body, Instant startsAt, Instant endsAt, Instant dueAt,
                      UUID assignedTo, UUID createdBy, Instant now) {
        this.id = UUID.randomUUID();
        this.circleId = circleId;
        this.type = type;
        this.title = title;
        this.body = body == null ? "" : body;
        this.startsAt = startsAt;
        this.endsAt = endsAt;
        this.dueAt = dueAt;
        this.assignedTo = assignedTo;
        this.createdBy = createdBy;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getCircleId() { return circleId; }
    public String getType() { return type; }
    public String getTitle() { return title; }
    public String getBody() { return body; }
    public Instant getStartsAt() { return startsAt; }
    public Instant getEndsAt() { return endsAt; }
    public Instant getDueAt() { return dueAt; }
    public UUID getAssignedTo() { return assignedTo; }
    public Instant getCompletedAt() { return completedAt; }
    public UUID getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }
    public boolean isDeleted() { return deletedAt != null; }

    public void update(String title, String body, Instant startsAt, Instant endsAt, Instant dueAt, UUID assignedTo, Boolean completed, Instant now) {
        if (title != null) this.title = title;
        if (body != null) this.body = body;
        if (startsAt != null) this.startsAt = startsAt;
        if (endsAt != null) this.endsAt = endsAt;
        if (dueAt != null) this.dueAt = dueAt;
        if (assignedTo != null) this.assignedTo = assignedTo;
        if (completed != null) this.completedAt = completed ? now : null;
        this.updatedAt = now;
    }
    public void delete(Instant now) { this.deletedAt = now; this.updatedAt = now; }
    public Instant getPinnedAt() { return pinnedAt; }
    public void setPinned(boolean on, Instant now) { this.pinnedAt = on ? (pinnedAt == null ? now : pinnedAt) : null; this.updatedAt = now; }
}
