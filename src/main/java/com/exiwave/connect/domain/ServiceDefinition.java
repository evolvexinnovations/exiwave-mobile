package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.ServiceCategory;
import com.exiwave.connect.domain.ConnectEnums.ServiceStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A citizen/customer-facing service in the catalog. */
@Entity
@Table(name = "service_definition")
public class ServiceDefinition {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "name", nullable = false, length = 120) private String name;
    @Enumerated(EnumType.STRING) @Column(name = "category", nullable = false, length = 32) private ServiceCategory category;
    @Column(name = "description", nullable = false, length = 500) private String description;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false, length = 16) private ServiceStatus status;
    @Column(name = "form_schema", nullable = false, columnDefinition = "text") private String formSchema;
    @Column(name = "workflow_id") private UUID workflowId;
    @Column(name = "connector_id") private UUID connectorId;
    @Column(name = "created_by") private UUID createdBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private long version;

    protected ServiceDefinition() {}
    /** New row with a random id; callers set the remaining fields. */
    public static ServiceDefinition create() { ServiceDefinition e = new ServiceDefinition(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public ServiceDefinition setOrgId(UUID v) { this.orgId = v; return this; }
    public String getName() { return name; }
    public ServiceDefinition setName(String v) { this.name = v; return this; }
    public ServiceCategory getCategory() { return category; }
    public ServiceDefinition setCategory(ServiceCategory v) { this.category = v; return this; }
    public String getDescription() { return description; }
    public ServiceDefinition setDescription(String v) { this.description = v; return this; }
    public ServiceStatus getStatus() { return status; }
    public ServiceDefinition setStatus(ServiceStatus v) { this.status = v; return this; }
    public String getFormSchema() { return formSchema; }
    public ServiceDefinition setFormSchema(String v) { this.formSchema = v; return this; }
    public UUID getWorkflowId() { return workflowId; }
    public ServiceDefinition setWorkflowId(UUID v) { this.workflowId = v; return this; }
    public UUID getConnectorId() { return connectorId; }
    public ServiceDefinition setConnectorId(UUID v) { this.connectorId = v; return this; }
    public UUID getCreatedBy() { return createdBy; }
    public ServiceDefinition setCreatedBy(UUID v) { this.createdBy = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public ServiceDefinition setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getUpdatedAt() { return updatedAt; }
    public ServiceDefinition setUpdatedAt(Instant v) { this.updatedAt = v; return this; }
    public long getVersion() { return version; }
}
