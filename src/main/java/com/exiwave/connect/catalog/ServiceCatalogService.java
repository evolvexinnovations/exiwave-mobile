package com.exiwave.connect.catalog;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.engine.ExecutionService;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.web.ConnectDtos.*;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowService;
import com.fasterxml.jackson.core.type.TypeReference;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

/**
 * Services catalog. A service is only ACTIVE (offered to citizens) when its workflow is published and
 * its connectors are usable; {@code integration} tells the truth about whether requests will reach a real
 * system (OPERATIONAL), a configured-but-unverified one (CONFIGURED), a simulator (SIMULATED) or nothing (UNAVAILABLE).
 */
@Service
public class ServiceCatalogService {
    private static final TypeReference<List<FormField>> FIELDS = new TypeReference<>() {};

    private final ConnectRepositories.Services services;
    private final ConnectRepositories.Requests requests;
    private final ConnectRepositories.Workflows workflows;
    private final ConnectRepositories.Versions versions;
    private final ConnectRepositories.Connectors connectors;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectRepositories.Executions executions;
    private final ConnectAccess access;
    private final ExecutionService executionService;
    private final UserDirectory directory;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final Clock clock;

    public ServiceCatalogService(ConnectRepositories.Services services, ConnectRepositories.Requests requests, ConnectRepositories.Workflows workflows,
                                 ConnectRepositories.Versions versions, ConnectRepositories.Connectors connectors, ConnectRepositories.Organizations orgs,
                                 ConnectRepositories.Executions executions, ConnectAccess access, ExecutionService executionService, UserDirectory directory,
                                 RateLimiter rateLimiter, AuditService audit, Clock clock) {
        this.services = services;
        this.requests = requests;
        this.workflows = workflows;
        this.versions = versions;
        this.connectors = connectors;
        this.orgs = orgs;
        this.executions = executions;
        this.access = access;
        this.executionService = executionService;
        this.directory = directory;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.clock = clock;
    }

    // ---------------------------------------------------------------- admin side
    @Transactional(readOnly = true)
    public List<ServiceView> list(AuthenticatedUser me, UUID orgId, String q, ServiceCategory category, ServiceStatus status) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_VIEW);
        return views(services.findAll((r, cq, cb) -> {
            List<jakarta.persistence.criteria.Predicate> p = new ArrayList<>();
            p.add(cb.equal(r.get("orgId"), ctx.orgId()));
            if (q != null && !q.isBlank()) p.add(cb.like(cb.lower(r.get("name")), "%" + q.trim().toLowerCase().replace("%", "") + "%"));
            if (category != null) p.add(cb.equal(r.get("category"), category));
            if (status != null) p.add(cb.equal(r.get("status"), status));
            return cb.and(p.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, Sort.by("name")));
    }

    @Transactional(readOnly = true)
    public PageResponse<ServiceView> adminList(AuthenticatedUser me, String q, ServiceStatus status, int page, int size) {
        access.requirePlatform(me);
        Page<ServiceDefinition> p = services.findAll((r, cq, cb) -> {
            List<jakarta.persistence.criteria.Predicate> ps = new ArrayList<>();
            if (q != null && !q.isBlank()) ps.add(cb.like(cb.lower(r.get("name")), "%" + q.trim().toLowerCase().replace("%", "") + "%"));
            if (status != null) ps.add(cb.equal(r.get("status"), status));
            return cb.and(ps.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "updatedAt")));
        return new PageResponse<>(views(p.getContent()), p.getNumber(), p.getSize(), p.getTotalElements(), p.getTotalPages(), p.hasNext());
    }

    @Transactional(readOnly = true)
    public ServiceView get(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_VIEW);
        return views(List.of(load(ctx, id))).get(0);
    }

    @Transactional
    public ServiceView create(AuthenticatedUser me, UUID orgId, SaveService req) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        Instant now = clock.instant();
        ServiceDefinition s = ServiceDefinition.create().setOrgId(ctx.orgId()).setStatus(ServiceStatus.DRAFT).setCreatedBy(me.userId()).setCreatedAt(now);
        apply(ctx, s, req);
        s.setUpdatedAt(now);
        services.save(s);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "SERVICE_CREATED", "service", s.getId().toString(), "SUCCESS", s.getName());
        return views(List.of(s)).get(0);
    }

    @Transactional
    public ServiceView update(AuthenticatedUser me, UUID orgId, UUID id, SaveService req) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        ServiceDefinition s = load(ctx, id);
        if (req.expectedVersion() != null && req.expectedVersion() != s.getVersion()) throw ApiException.conflict("This service was changed by someone else. Reload and try again.");
        apply(ctx, s, req);
        s.setUpdatedAt(clock.instant());
        services.save(s);
        ServiceView v = views(List.of(s)).get(0);
        if (s.getStatus() == ServiceStatus.ACTIVE && "UNAVAILABLE".equals(v.integration())) {
            s.setStatus(ServiceStatus.INACTIVE);
            services.save(s);
            v = views(List.of(s)).get(0);
        }
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "SERVICE_UPDATED", "service", id.toString(), "SUCCESS", null);
        return v;
    }

    @Transactional
    public ServiceView setActive(AuthenticatedUser me, UUID orgId, UUID id, boolean active) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        ServiceDefinition s = load(ctx, id);
        if (active) {
            ServiceView v = views(List.of(s)).get(0);
            if ("UNAVAILABLE".equals(v.integration()))
                throw new ApiException(ErrorCode.BUSINESS_RULE_VIOLATION, "This service cannot be activated yet: " + String.join("; ", v.integrationIssues()));
        }
        s.setStatus(active ? ServiceStatus.ACTIVE : ServiceStatus.INACTIVE).setUpdatedAt(clock.instant());
        services.save(s);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), active ? "SERVICE_ACTIVATED" : "SERVICE_DEACTIVATED", "service", id.toString(), "SUCCESS", null);
        return views(List.of(s)).get(0);
    }

    @Transactional(readOnly = true)
    public PageResponse<RequestView> requests(AuthenticatedUser me, UUID orgId, UUID serviceId, RequestStatus status, String q, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_VIEW);
        return requestPage(requests.findAll((r, cq, cb) -> {
            List<jakarta.persistence.criteria.Predicate> p = new ArrayList<>();
            p.add(cb.equal(r.get("orgId"), ctx.orgId()));
            if (serviceId != null) p.add(cb.equal(r.get("serviceId"), serviceId));
            if (status != null) p.add(cb.equal(r.get("status"), status));
            if (q != null && !q.isBlank()) p.add(cb.like(cb.lower(r.get("reference")), "%" + q.trim().toLowerCase().replace("%", "") + "%"));
            return cb.and(p.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "createdAt"))), true);
    }

    // ---------------------------------------------------------------- citizen side
    /** Active services of active organizations, for the ExiWave app. */
    @Transactional(readOnly = true)
    public List<ServiceView> publicCatalog(AuthenticatedUser me, ServiceCategory category) {
        List<ServiceDefinition> list = services.findAll((r, cq, cb) -> {
            List<jakarta.persistence.criteria.Predicate> p = new ArrayList<>();
            p.add(cb.equal(r.get("status"), ServiceStatus.ACTIVE));
            if (category != null) p.add(cb.equal(r.get("category"), category));
            return cb.and(p.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, Sort.by("name"));
        Set<UUID> active = new HashSet<>();
        orgs.findByIdIn(list.stream().map(ServiceDefinition::getOrgId).distinct().toList()).forEach(o -> { if (o.getStatus() == OrgStatus.ACTIVE) active.add(o.getId()); });
        return views(list.stream().filter(s -> active.contains(s.getOrgId())).toList()).stream()
                .map(v -> new ServiceView(v.id(), v.orgId(), v.orgName(), v.name(), v.category(), v.description(), v.status(), v.fields(), null, null, null, null, null, null,
                        v.integration(), List.of(), 0, v.updatedAt(), v.version())).toList();
    }

    @Transactional(noRollbackFor = ApiException.class)
    public RequestView submit(AuthenticatedUser me, UUID serviceId, SubmitRequest req) {
        rateLimiter.check("connect:submit:" + me.userId(), 20, Duration.ofHours(1));
        ServiceDefinition s = services.findById(serviceId).filter(x -> x.getStatus() == ServiceStatus.ACTIVE).orElseThrow(() -> ApiException.notFound("Service"));
        Organization org = orgs.findById(s.getOrgId()).filter(o -> o.getStatus() == OrgStatus.ACTIVE).orElseThrow(() -> ApiException.notFound("Service"));
        Map<String, Object> data = validateForm(fields(s), req.data());
        Workflow w = s.getWorkflowId() == null ? null : workflows.findByIdAndOrgId(s.getWorkflowId(), s.getOrgId()).orElse(null);
        if (w == null || w.getCurrentVersionId() == null || !(w.getStatus() == WorkflowStatus.PUBLISHED || w.getStatus() == WorkflowStatus.PENDING_APPROVAL))
            throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "This service is temporarily unavailable. Please try again later.");
        Instant now = clock.instant();
        ServiceRequest r = ServiceRequest.create().setOrgId(s.getOrgId()).setServiceId(s.getId()).setReference(reference()).setApplicantId(me.userId())
                .setData(Json.write(data, 32_000, "Application")).setStatus(RequestStatus.SUBMITTED).setCreatedAt(now).setUpdatedAt(now);
        requests.save(r);
        Map<String, Object> input = new LinkedHashMap<>(data);
        WorkflowExecution e = executionService.startInternal(w, "TRIGGER_FORM", input, "request:" + r.getId(), me.userId());
        r.setExecutionId(e.getId());
        requests.save(r);
        audit.recordOrg(s.getOrgId(), me.userId(), me.deviceId(), "SERVICE_REQUEST_SUBMITTED", "service_request", r.getId().toString(), "SUCCESS", r.getReference());
        return request(r, s.getName(), org.getName(), e.getStatus().name(), null, false);
    }

    @Transactional(readOnly = true)
    public PageResponse<RequestView> myRequests(AuthenticatedUser me, int page, int size) {
        return requestPage(requests.findByApplicantIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100))), false);
    }

    @Transactional(readOnly = true)
    public RequestView myRequest(AuthenticatedUser me, UUID id) {
        ServiceRequest r = requests.findById(id).filter(x -> me.userId().equals(x.getApplicantId())).orElseThrow(() -> ApiException.notFound("Request"));
        return requestPage(new org.springframework.data.domain.PageImpl<>(List.of(r)), false).items().get(0);
    }

    // ---------------------------------------------------------------- internals
    private void apply(OrgContext ctx, ServiceDefinition s, SaveService req) {
        if (req.workflowId() != null && workflows.findByIdAndOrgId(req.workflowId(), ctx.orgId()).isEmpty()) throw ApiException.badRequest("The workflow does not exist in this organization.");
        if (req.connectorId() != null && connectors.findByIdAndOrgId(req.connectorId(), ctx.orgId()).isEmpty()) throw ApiException.badRequest("The connector does not exist in this organization.");
        List<FormField> fields = req.fields() == null ? List.of() : req.fields();
        Set<String> names = new HashSet<>();
        for (FormField f : fields) {
            if (!names.add(f.name())) throw ApiException.badRequest("Duplicate form field: " + f.name());
            if ("SELECT".equals(f.type()) && (f.options() == null || f.options().isEmpty())) throw ApiException.badRequest("Field " + f.name() + " needs options.");
        }
        s.setName(req.name().trim()).setCategory(req.category()).setDescription(req.description() == null ? "" : req.description().trim())
                .setFormSchema(Json.write(Map.of("fields", fields), 32_000, "Form")).setWorkflowId(req.workflowId()).setConnectorId(req.connectorId());
    }

    static Map<String, Object> validateForm(List<FormField> fields, Map<String, Object> data) {
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, String> errors = new LinkedHashMap<>();
        for (FormField f : fields) {
            Object v = data.get(f.name());
            String s = v == null ? "" : String.valueOf(v).trim();
            if (s.isEmpty()) { if (f.required()) errors.put(f.name(), f.label() + " is required"); continue; }
            if (s.length() > 2000) { errors.put(f.name(), f.label() + " is too long"); continue; }
            String type = f.type() == null ? "TEXT" : f.type();
            switch (type) {
                case "NUMBER" -> { if (!s.matches("-?\\d{1,15}(\\.\\d{1,6})?")) errors.put(f.name(), f.label() + " must be a number"); }
                case "EMAIL" -> { if (!s.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) errors.put(f.name(), f.label() + " must be an email address"); }
                case "PHONE" -> { if (!s.replaceAll("[\\s()-]", "").matches("\\+?\\d{8,15}")) errors.put(f.name(), f.label() + " must be a phone number"); }
                case "DATE" -> { try { LocalDate.parse(s); } catch (Exception e) { errors.put(f.name(), f.label() + " must be a date (YYYY-MM-DD)"); } }
                case "SELECT" -> { if (f.options() == null || !f.options().contains(s)) errors.put(f.name(), f.label() + " has an invalid choice"); }
                default -> { }
            }
            out.put(f.name(), "NUMBER".equals(type) && !errors.containsKey(f.name()) ? (Object) Double.valueOf(s) : s);
        }
        if (!errors.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "Please correct the highlighted fields.", errors);
        return out;
    }

    private static final java.security.SecureRandom RANDOM = new java.security.SecureRandom();

    /** Human-friendly unguessable reference, e.g. EXW-7KQ2M9XA (no 0/O/1/I). */
    static String reference() {
        String alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        StringBuilder sb = new StringBuilder("EXW-");
        for (int i = 0; i < 8; i++) sb.append(alphabet.charAt(RANDOM.nextInt(alphabet.length())));
        return sb.toString();
    }

    ServiceDefinition load(OrgContext ctx, UUID id) {
        return services.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Service"));
    }

    static List<FormField> fields(ServiceDefinition s) {
        try {
            Object f = Json.map(s.getFormSchema()).get("fields");
            return f == null ? List.of() : Json.MAPPER.convertValue(f, FIELDS);
        } catch (IllegalArgumentException e) {
            return List.of();
        }
    }

    public List<ServiceView> views(List<ServiceDefinition> list) {
        if (list.isEmpty()) return List.of();
        Map<UUID, Workflow> wfs = new HashMap<>();
        workflows.findByIdIn(list.stream().map(ServiceDefinition::getWorkflowId).filter(Objects::nonNull).distinct().toList()).forEach(w -> wfs.put(w.getId(), w));
        Map<UUID, String> orgNames = new HashMap<>();
        orgs.findByIdIn(list.stream().map(ServiceDefinition::getOrgId).distinct().toList()).forEach(o -> orgNames.put(o.getId(), o.getName()));
        Instant since = clock.instant().minus(Duration.ofDays(30));
        List<ServiceView> out = new ArrayList<>();
        for (ServiceDefinition s : list) {
            Workflow w = s.getWorkflowId() == null ? null : wfs.get(s.getWorkflowId());
            Set<UUID> connIds = new LinkedHashSet<>();
            if (s.getConnectorId() != null) connIds.add(s.getConnectorId());
            if (w != null && w.getCurrentVersionId() != null) versions.findById(w.getCurrentVersionId()).ifPresent(v -> connIds.addAll(connectorIds(WorkflowService.definition(v.getDefinition()))));
            List<Connector> conns = connIds.isEmpty() ? List.of() : connectors.findAllById(connIds).stream().filter(c -> c.getOrgId().equals(s.getOrgId())).toList();
            List<String> issues = new ArrayList<>();
            boolean blocking = false;
            if (w == null) { issues.add("No workflow is linked"); blocking = true; }
            else if (w.getCurrentVersionId() == null) { issues.add("The workflow has never been published"); blocking = true; }
            else if (w.getStatus() == WorkflowStatus.DISABLED || w.getStatus() == WorkflowStatus.ARCHIVED) { issues.add("The workflow is " + w.getStatus().name().toLowerCase()); blocking = true; }
            boolean sandbox = false, unverified = false;
            for (Connector c : conns) {
                if (c.getStatus() == ConnectorStatus.DISABLED) { issues.add("Connector \"" + c.getName() + "\" is disabled"); blocking = true; }
                else if (c.getType() == ConnectorType.SANDBOX || c.getMode() == ConnectorMode.SANDBOX) sandbox = true;
                else if (c.getStatus() == ConnectorStatus.FAILING) { issues.add("Connector \"" + c.getName() + "\" is failing: " + Objects.toString(c.getLastError(), "")); unverified = true; }
                else if (c.getStatus() == ConnectorStatus.UNVERIFIED) { issues.add("Connector \"" + c.getName() + "\" has not been verified"); unverified = true; }
            }
            if (sandbox && !blocking) issues.add("Uses a sandbox connector — requests are simulated, no real system is contacted");
            String integration = blocking ? "UNAVAILABLE" : sandbox ? "SIMULATED" : unverified ? "CONFIGURED" : "OPERATIONAL";
            Connector main = s.getConnectorId() == null ? null : conns.stream().filter(c -> c.getId().equals(s.getConnectorId())).findFirst().orElse(null);
            long count = requests.count((r, q, cb) -> cb.and(cb.equal(r.get("serviceId"), s.getId()), cb.greaterThanOrEqualTo(r.get("createdAt"), since)));
            out.add(new ServiceView(s.getId(), s.getOrgId(), orgNames.get(s.getOrgId()), s.getName(), s.getCategory(), s.getDescription(), s.getStatus(), fields(s),
                    s.getWorkflowId(), w == null ? null : w.getName(), w == null ? null : w.getStatus().name(), s.getConnectorId(), main == null ? null : main.getName(),
                    main == null ? null : main.getStatus().name(), integration, issues, count, s.getUpdatedAt(), s.getVersion()));
        }
        return out;
    }

    static Set<UUID> connectorIds(WorkflowDefinition def) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (WorkflowDefinition.Node n : def.nodes()) {
            Object c = n.cfg().get("connectorId");
            if (c != null) try { ids.add(UUID.fromString(String.valueOf(c))); } catch (IllegalArgumentException ignored) { }
        }
        return ids;
    }

    private PageResponse<RequestView> requestPage(Page<ServiceRequest> p, boolean includeApplicant) {
        Map<UUID, ServiceDefinition> svc = new HashMap<>();
        services.findByIdIn(p.getContent().stream().map(ServiceRequest::getServiceId).distinct().toList()).forEach(s -> svc.put(s.getId(), s));
        Map<UUID, String> orgNames = new HashMap<>();
        orgs.findByIdIn(p.getContent().stream().map(ServiceRequest::getOrgId).distinct().toList()).forEach(o -> orgNames.put(o.getId(), o.getName()));
        Map<UUID, String> exStatus = new HashMap<>();
        executions.findAllById(p.getContent().stream().map(ServiceRequest::getExecutionId).filter(Objects::nonNull).toList()).forEach(e -> exStatus.put(e.getId(), e.getStatus().name()));
        Map<UUID, UserRef> refs = includeApplicant ? directory.refs(p.getContent().stream().map(ServiceRequest::getApplicantId).toList()) : Map.of();
        return PageResponse.from(p, r -> {
            RequestView v = request(r, svc.containsKey(r.getServiceId()) ? svc.get(r.getServiceId()).getName() : null, orgNames.get(r.getOrgId()),
                    exStatus.get(r.getExecutionId()), refs.get(r.getApplicantId()), includeApplicant);
            return v;
        });
    }

    private static RequestView request(ServiceRequest r, String serviceName, String orgName, String executionStatus, UserRef applicant, boolean internal) {
        return new RequestView(r.getId(), r.getReference(), r.getServiceId(), serviceName, orgName, r.getStatus(), r.getStatusNote(), Json.map(r.getData()),
                internal ? r.getExecutionId() : null, internal ? executionStatus : null, applicant, r.getCreatedAt(), r.getUpdatedAt());
    }
}
