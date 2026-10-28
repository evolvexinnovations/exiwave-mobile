package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.ConnectorAuth;
import com.exiwave.connect.domain.ConnectEnums.ConnectorMode;
import com.exiwave.connect.domain.ConnectEnums.ConnectorStatus;
import com.exiwave.connect.domain.ConnectEnums.ConnectorType;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** An external system ExiWave Connect talks to. Secrets are stored encrypted and never serialized. */
@Entity
@Table(name = "connector")
public class Connector {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "name", nullable = false, length = 120) private String name;
    @Enumerated(EnumType.STRING) @Column(name = "type", nullable = false, length = 24) private ConnectorType type;
    @Enumerated(EnumType.STRING) @Column(name = "mode", nullable = false, length = 16) private ConnectorMode mode;
    @Column(name = "base_url", length = 500) private String baseUrl;
    @Enumerated(EnumType.STRING) @Column(name = "auth_type", nullable = false, length = 24) private ConnectorAuth authType;
    @Column(name = "auth_header", length = 64) private String authHeader;
    @Column(name = "secret_ciphertext", length = 2048) private String secretCiphertext;
    @Column(name = "config", nullable = false, columnDefinition = "text") private String config;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false, length = 16) private ConnectorStatus status;
    @Column(name = "last_checked_at") private Instant lastCheckedAt;
    @Column(name = "last_success_at") private Instant lastSuccessAt;
    @Column(name = "last_error", length = 500) private String lastError;
    @Column(name = "created_by") private UUID createdBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private long version;

    protected Connector() {}
    /** New row with a random id; callers set the remaining fields. */
    public static Connector create() { Connector e = new Connector(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public Connector setOrgId(UUID v) { this.orgId = v; return this; }
    public String getName() { return name; }
    public Connector setName(String v) { this.name = v; return this; }
    public ConnectorType getType() { return type; }
    public Connector setType(ConnectorType v) { this.type = v; return this; }
    public ConnectorMode getMode() { return mode; }
    public Connector setMode(ConnectorMode v) { this.mode = v; return this; }
    public String getBaseUrl() { return baseUrl; }
    public Connector setBaseUrl(String v) { this.baseUrl = v; return this; }
    public ConnectorAuth getAuthType() { return authType; }
    public Connector setAuthType(ConnectorAuth v) { this.authType = v; return this; }
    public String getAuthHeader() { return authHeader; }
    public Connector setAuthHeader(String v) { this.authHeader = v; return this; }
    public String getSecretCiphertext() { return secretCiphertext; }
    public Connector setSecretCiphertext(String v) { this.secretCiphertext = v; return this; }
    public String getConfig() { return config; }
    public Connector setConfig(String v) { this.config = v; return this; }
    public ConnectorStatus getStatus() { return status; }
    public Connector setStatus(ConnectorStatus v) { this.status = v; return this; }
    public Instant getLastCheckedAt() { return lastCheckedAt; }
    public Connector setLastCheckedAt(Instant v) { this.lastCheckedAt = v; return this; }
    public Instant getLastSuccessAt() { return lastSuccessAt; }
    public Connector setLastSuccessAt(Instant v) { this.lastSuccessAt = v; return this; }
    public String getLastError() { return lastError; }
    public Connector setLastError(String v) { this.lastError = v; return this; }
    public UUID getCreatedBy() { return createdBy; }
    public Connector setCreatedBy(UUID v) { this.createdBy = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public Connector setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Connector setUpdatedAt(Instant v) { this.updatedAt = v; return this; }
    public long getVersion() { return version; }
}
