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
    @Enumerated(EnumType.STRING) @Column(length = 24) private ConnectEnums.Industry industry;
    @Column(name = "logo_url", length = 500) private String logoUrl;
    @Column(length = 300) private String website;
    @Column(name = "contact_email", length = 255) private String contactEmail;
    @Column(name = "contact_phone", length = 24) private String contactPhone;
    @Column(name = "allowed_link_domains", nullable = false, length = 1000) private String allowedLinkDomains = "";
    /** Catalogue codes (table industry): sector and optional sub-industry. */
    @Column(name = "industry_code", length = 48) private String industryCode;
    @Column(name = "sub_industry_code", length = 48) private String subIndustryCode;
    /** Created by its owner through "Register your business" (not by a platform admin). */
    @Column(name = "self_registered", nullable = false) private boolean selfRegistered;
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
    public String getIndustryCode() { return industryCode; }
    public String getSubIndustryCode() { return subIndustryCode; }
    public boolean isSelfRegistered() { return selfRegistered; }
    public void setIndustryCodes(String sector, String sub, ConnectEnums.Industry family, Instant now) {
        this.industryCode = sector; this.subIndustryCode = sub; if (family != null) this.industry = family; this.updatedAt = now;
    }
    public void markSelfRegistered() { this.selfRegistered = true; }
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
    public ConnectEnums.Industry getIndustry() { return industry; }
    public String getLogoUrl() { return logoUrl; }
    public String getWebsite() { return website; }
    public String getContactEmail() { return contactEmail; }
    public String getContactPhone() { return contactPhone; }
    /** Lower-case host names catalog links and checkout URLs may point to. */
    public java.util.List<String> getAllowedLinkDomains() {
        return allowedLinkDomains == null || allowedLinkDomains.isBlank() ? java.util.List.of() : java.util.List.of(allowedLinkDomains.split(","));
    }
    public void setProfile(ConnectEnums.Industry industry, String logoUrl, String website, String contactEmail, String contactPhone, Instant now) {
        this.industry = industry;
        this.logoUrl = logoUrl;
        this.website = website;
        this.contactEmail = contactEmail;
        this.contactPhone = contactPhone;
        this.updatedAt = now;
    }
    public void setAllowedLinkDomains(java.util.List<String> domains, Instant now) { this.allowedLinkDomains = String.join(",", domains); this.updatedAt = now; }
    public void setSettings(String settings, Instant now) { this.settings = settings; this.updatedAt = now; }
    public void setStatus(OrgStatus status, Instant now) { this.status = status; this.updatedAt = now; }
}
