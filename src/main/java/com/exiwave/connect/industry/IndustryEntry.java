package com.exiwave.connect.industry;

import jakarta.persistence.*;

import java.time.Instant;

/** One sector or sub-industry of the catalogue (master data, editable by platform admins — never hard-coded in the engine). */
@Entity
@Table(name = "industry")
public class IndustryEntry {
    @Id @Column(length = 48) private String code;
    @Column(name = "parent_code", length = 48) private String parentCode;
    @Column(nullable = false, length = 80) private String name;
    @Column(nullable = false, length = 300) private String description = "";
    /** Verification / tick family: one of ConnectEnums.Industry (drives document rules, email rules and the tick colour). */
    @Column(nullable = false, length = 24) private String family;
    @Column(nullable = false, columnDefinition = "text") private String labels = "{}";
    @Column(name = "sort_order", nullable = false) private int sortOrder;
    @Column(nullable = false) private boolean active = true;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected IndustryEntry() {}

    public IndustryEntry(String code, String parentCode, String name, String description, String family, String labels, int sortOrder, Instant now) {
        this.code = code; this.parentCode = parentCode; this.name = name; this.description = description == null ? "" : description;
        this.family = family; this.labels = labels == null ? "{}" : labels; this.sortOrder = sortOrder; this.createdAt = now; this.updatedAt = now;
    }

    public String getCode() { return code; }
    public String getParentCode() { return parentCode; }
    public String getName() { return name; }
    public String getDescription() { return description; }
    public String getFamily() { return family; }
    public String getLabels() { return labels; }
    public int getSortOrder() { return sortOrder; }
    public boolean isActive() { return active; }
    public boolean isSector() { return parentCode == null; }

    void update(String name, String description, String family, String labels, Integer sortOrder, Boolean active, Instant now) {
        if (name != null) this.name = name;
        if (description != null) this.description = description;
        if (family != null) this.family = family;
        if (labels != null) this.labels = labels;
        if (sortOrder != null) this.sortOrder = sortOrder;
        if (active != null) this.active = active;
        this.updatedAt = now;
    }
}
