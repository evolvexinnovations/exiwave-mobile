package com.exiwave.circles;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A Real-Life Circle: an activity/interest community with shared coordination items. Not a chat group. */
@Entity
@Table(name = "circle")
public class Circle {
    @Id
    private UUID id;
    @Column(nullable = false, length = 100)
    private String name;
    @Column(nullable = false, length = 16)
    private String kind;
    @Column(nullable = false, length = 500)
    private String description = "";
    @Column(name = "created_by", nullable = false)
    private UUID createdBy;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
    @Column(name = "deleted_at")
    private Instant deletedAt;
    @Version
    private long version;

    protected Circle() {}

    public Circle(String name, String kind, String description, UUID createdBy, Instant now) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.kind = kind;
        this.description = description == null ? "" : description;
        this.createdBy = createdBy;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public String getName() { return name; }
    public String getKind() { return kind; }
    public String getDescription() { return description; }
    public UUID getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }
    public boolean isDeleted() { return deletedAt != null; }

    public void update(String name, String description, Instant now) {
        if (name != null) this.name = name;
        if (description != null) this.description = description;
        this.updatedAt = now;
    }
    public void delete(Instant now) { this.deletedAt = now; this.updatedAt = now; }
}
