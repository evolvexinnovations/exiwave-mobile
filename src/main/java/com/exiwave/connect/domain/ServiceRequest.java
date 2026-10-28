package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.RequestStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** An application submitted against a service (the record UPDATE_RECORD nodes change). */
@Entity
@Table(name = "service_request")
public class ServiceRequest {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "service_id", nullable = false) private UUID serviceId;
    @Column(name = "reference", nullable = false, length = 24) private String reference;
    @Column(name = "applicant_id") private UUID applicantId;
    @Column(name = "data", nullable = false, columnDefinition = "text") private String data;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false, length = 24) private RequestStatus status;
    @Column(name = "status_note", length = 300) private String statusNote;
    @Column(name = "execution_id") private UUID executionId;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected ServiceRequest() {}
    /** New row with a random id; callers set the remaining fields. */
    public static ServiceRequest create() { ServiceRequest e = new ServiceRequest(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public ServiceRequest setOrgId(UUID v) { this.orgId = v; return this; }
    public UUID getServiceId() { return serviceId; }
    public ServiceRequest setServiceId(UUID v) { this.serviceId = v; return this; }
    public String getReference() { return reference; }
    public ServiceRequest setReference(String v) { this.reference = v; return this; }
    public UUID getApplicantId() { return applicantId; }
    public ServiceRequest setApplicantId(UUID v) { this.applicantId = v; return this; }
    public String getData() { return data; }
    public ServiceRequest setData(String v) { this.data = v; return this; }
    public RequestStatus getStatus() { return status; }
    public ServiceRequest setStatus(RequestStatus v) { this.status = v; return this; }
    public String getStatusNote() { return statusNote; }
    public ServiceRequest setStatusNote(String v) { this.statusNote = v; return this; }
    public UUID getExecutionId() { return executionId; }
    public ServiceRequest setExecutionId(UUID v) { this.executionId = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public ServiceRequest setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getUpdatedAt() { return updatedAt; }
    public ServiceRequest setUpdatedAt(Instant v) { this.updatedAt = v; return this; }
}
