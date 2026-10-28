package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.OrgCategory;
import com.exiwave.connect.domain.ConnectEnums.OrgStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A tenant. Every Connect resource belongs to exactly one organization. */
@Entity
@Table(name = "organization")
public class Organization {
    @Id private UUID id;
    @Column(nullable = false, length = 120) private String name;
    @Column(nullable = false, length = 64, unique = true) private String slug;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 24) private OrgCategory category;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private OrgStatus status;
    @Column(nullable = false, length = 500) private String description = "";
    @Column(nullable = false, columnDefinition = "text") private String settings = "{}";
    @Column(name = "created_by") private UUID createdBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private long version;

    protected Organization() {}

    public Organization(String name, String slug, OrgCategory category, String description, UUID createdBy, Instant now) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.slug = slug;
        this.category = category;
        this.description = description == null ? "" : description;
        this.status = OrgStatus.ACTIVE;
        this.createdBy = createdBy;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public String getName() { return name; }
    public String getSlug() { return slug; }
    public OrgCategory getCategory() { return category; }
    public OrgStatus getStatus() { return status; }
    public String getDescription() { return description; }
    public String getSettings() { return settings; }
    public UUID getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }

    public void update(String name, OrgCategory category, String description, Instant now) {
        if (name != null) this.name = name;
        if (category != null) this.category = category;
        if (description != null) this.description = description;
        this.updatedAt = now;
    }
    public void setSettings(String settings, Instant now) { this.settings = settings; this.updatedAt = now; }
    public void setStatus(OrgStatus status, Instant now) { this.status = status; this.updatedAt = now; }
}
