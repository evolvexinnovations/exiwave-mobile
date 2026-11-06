package com.exiwave.connect.integration;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Connector;
import com.exiwave.connect.domain.ConnectorCall;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.web.ConnectDtos.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/** Systems & connectors: configuration, encrypted credentials, health checks and call diagnostics. */
@Service
public class ConnectorService {
    private static final Set<String> CONFIG_KEYS = Set.of("healthPath", "host", "port", "username", "fromAddress", "latencyMs", "failureMode",
            "responseBody", "toField", "messageField", "description",
            // order systems (connect/orders/OrderSystems): which preset, and where the order fields are for "Other software"
            "preset", "lookupPath", "statusPath", "trackingPath", "etaPath", "updatePath", "updateMethod");

    private final ConnectRepositories.Connectors connectors;
    private final ConnectRepositories.ConnectorCalls calls;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectAccess access;
    private final SecretCipher cipher;
    private final OutboundHttp http;
    private final IntegrationGateway gateway;
    private final AuditService audit;
    private final Clock clock;

    public ConnectorService(ConnectRepositories.Connectors connectors, ConnectRepositories.ConnectorCalls calls, ConnectRepositories.Organizations orgs,
                            ConnectAccess access, SecretCipher cipher, OutboundHttp http, IntegrationGateway gateway, AuditService audit, Clock clock) {
        this.connectors = connectors;
        this.calls = calls;
        this.orgs = orgs;
        this.access = access;
        this.cipher = cipher;
        this.http = http;
        this.gateway = gateway;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<ConnectorView> list(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.CONNECTOR_VIEW);
        return views(connectors.findByOrgIdOrderByName(ctx.orgId()));
    }

    @Transactional(readOnly = true)
    public ConnectorView get(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.CONNECTOR_VIEW);
        return views(List.of(load(ctx, id))).get(0);
    }

    @Transactional
    public ConnectorView create(AuthenticatedUser me, UUID orgId, SaveConnector req) {
        OrgContext ctx = access.require(me, orgId, Permission.CONNECTOR_MANAGE);
        if (connectors.count((r, q, cb) -> cb.equal(r.get("orgId"), ctx.orgId())) >= 100) throw ApiException.badRequest("Connector limit reached (100).");
        Instant now = clock.instant();
        Connector c = Connector.create().setOrgId(ctx.orgId()).setCreatedBy(me.userId()).setCreatedAt(now).setStatus(ConnectorStatus.UNVERIFIED);
        apply(c, req, true);
        c.setUpdatedAt(now);
        connectors.save(c);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CONNECTOR_CREATED", "connector", c.getId().toString(), "SUCCESS", c.getType() + " " + c.getMode());
        return views(List.of(c)).get(0);
    }

    @Transactional
    public ConnectorView update(AuthenticatedUser me, UUID orgId, UUID id, SaveConnector req) {
        OrgContext ctx = access.require(me, orgId, Permission.CONNECTOR_MANAGE);
        Connector c = load(ctx, id);
        if (req.expectedVersion() != null && req.expectedVersion() != c.getVersion())
            throw ApiException.conflict("This connector was changed by someone else. Reload and try again.");
        boolean secretChanged = req.secret() != null;
        String beforeUrl = c.getBaseUrl();
        apply(c, req, false);
        // changing where/how we connect invalidates the previous verification
        if (secretChanged || !Objects.equals(beforeUrl, c.getBaseUrl())) {
            if (c.getStatus() != ConnectorStatus.DISABLED) c.setStatus(ConnectorStatus.UNVERIFIED);
        }
        c.setUpdatedAt(clock.instant());
        connectors.save(c);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), secretChanged ? "CONNECTOR_CREDENTIAL_CHANGED" : "CONNECTOR_UPDATED", "connector", id.toString(), "SUCCESS", null);
        return views(List.of(c)).get(0);
    }

    @Transactional
    public ConnectorView setEnabled(AuthenticatedUser me, UUID orgId, UUID id, boolean enabled) {
        OrgContext ctx = access.require(me, orgId, Permission.CONNECTOR_MANAGE);
        Connector c = load(ctx, id);
        c.setStatus(enabled ? ConnectorStatus.UNVERIFIED : ConnectorStatus.DISABLED).setUpdatedAt(clock.instant());
        connectors.save(c);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), enabled ? "CONNECTOR_ENABLED" : "CONNECTOR_DISABLED", "connector", id.toString(), "SUCCESS", null);
        return views(List.of(c)).get(0);
    }

    /** Runs a real health check (or the sandbox simulator) and returns the evidence. */
    public TestResult test(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.CONNECTOR_MANAGE);
        Connector c = load(ctx, id);
        if (c.getStatus() == ConnectorStatus.DISABLED) throw ApiException.invalidState("Enable the connector before testing it.");
        IntegrationGateway.CallResult r = gateway.healthCheck(c);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CONNECTOR_TESTED", "connector", id.toString(), r.ok() ? "SUCCESS" : "FAILURE", r.outcome());
        String msg = r.ok() ? (r.simulated() ? "Sandbox connector responded (simulated — no real system was contacted)." : "Connection verified.")
                : r.error();
        return new TestResult(r.ok(), r.outcome(), r.status(), r.durationMs(), msg);
    }

    @Transactional(readOnly = true)
    public PageResponse<ConnectorCallView> calls(AuthenticatedUser me, UUID orgId, UUID id, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.CONNECTOR_VIEW);
        load(ctx, id);
        return PageResponse.from(calls.findByConnectorIdAndOrgIdOrderByCreatedAtDesc(id, ctx.orgId(), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100))),
                ConnectorService::call);
    }

    /** Admin Console: inventory across organizations. */
    @Transactional(readOnly = true)
    public PageResponse<ConnectorView> adminList(AuthenticatedUser me, String q, ConnectorStatus status, int page, int size) {
        access.requirePlatform(me);
        var p = connectors.findAll((r, cq, cb) -> {
            List<jakarta.persistence.criteria.Predicate> ps = new ArrayList<>();
            if (q != null && !q.isBlank()) ps.add(cb.like(cb.lower(r.get("name")), "%" + q.trim().toLowerCase().replace("%", "") + "%"));
            if (status != null) ps.add(cb.equal(r.get("status"), status));
            return cb.and(ps.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "updatedAt")));
        List<ConnectorView> v = views(p.getContent());
        return new PageResponse<>(v, p.getNumber(), p.getSize(), p.getTotalElements(), p.getTotalPages(), p.hasNext());
    }

    public Connector load(OrgContext ctx, UUID id) {
        return connectors.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Connector"));
    }

    private void apply(Connector c, SaveConnector req, boolean creating) {
        if (!creating && req.type() != c.getType()) throw ApiException.badRequest("A connector's type cannot be changed.");
        c.setName(req.name().trim()).setType(req.type());
        ConnectorMode mode = req.type() == ConnectorType.SANDBOX ? ConnectorMode.SANDBOX : (req.mode() == null ? ConnectorMode.LIVE : req.mode());
        c.setMode(mode);
        c.setAuthType(req.authType() == null ? ConnectorAuth.NONE : req.authType()).setAuthHeader(blankToNull(req.authHeader()));
        Map<String, Object> cfg = new LinkedHashMap<>();
        if (req.config() != null) for (var e : req.config().entrySet()) {
            if (!CONFIG_KEYS.contains(e.getKey())) throw ApiException.badRequest("Unknown connector setting: " + e.getKey());
            cfg.put(e.getKey(), e.getValue());
        }
        c.setConfig(Json.write(cfg, 8000, "Connector settings"));
        String url = blankToNull(req.baseUrl());
        if (req.type() == ConnectorType.HTTP_API || req.type() == ConnectorType.SMS_GATEWAY) {
            if (url == null) throw ApiException.badRequest("Base URL is required.");
            if (mode == ConnectorMode.LIVE) {
                try {
                    http.validate(url);
                } catch (OutboundHttp.BlockedException e) {
                    throw ApiException.badRequest("Base URL rejected: " + e.getMessage());
                }
            } else if (!url.matches("https?://[^\\s]+")) throw ApiException.badRequest("Base URL must start with https://");
        }
        if (req.type() == ConnectorType.SMTP_EMAIL && mode == ConnectorMode.LIVE && (cfg.get("host") == null || String.valueOf(cfg.get("host")).isBlank()))
            throw ApiException.badRequest("SMTP host is required.");
        c.setBaseUrl(url);
        if (req.secret() != null) c.setSecretCiphertext(req.secret().isEmpty() ? null : cipher.encrypt(req.secret()));
        if (c.getAuthType() != ConnectorAuth.NONE && c.getSecretCiphertext() == null && mode == ConnectorMode.LIVE && req.type() != ConnectorType.SMTP_EMAIL)
            throw ApiException.badRequest("This authentication method needs a credential.");
    }

    public List<ConnectorView> views(List<Connector> list) {
        if (list.isEmpty()) return List.of();
        Map<UUID, Long> usage = new HashMap<>();
        for (Object[] row : calls.usageSince(list.stream().map(Connector::getId).toList(), clock.instant().minus(Duration.ofDays(1))))
            usage.put((UUID) row[0], ((Number) row[1]).longValue());
        Map<UUID, String> orgNames = new HashMap<>();
        orgs.findByIdIn(list.stream().map(Connector::getOrgId).distinct().toList()).forEach(o -> orgNames.put(o.getId(), o.getName()));
        return list.stream().map(c -> new ConnectorView(c.getId(), c.getName(), c.getType(), c.getMode(), c.getBaseUrl(), c.getAuthType(), c.getAuthHeader(),
                c.getSecretCiphertext() != null, Json.map(c.getConfig()), c.getStatus(), c.getLastCheckedAt(), c.getLastSuccessAt(), c.getLastError(),
                usage.getOrDefault(c.getId(), 0L), c.getCreatedAt(), c.getUpdatedAt(), c.getVersion(), orgNames.get(c.getOrgId()), c.getOrgId())).toList();
    }

    static ConnectorCallView call(ConnectorCall c) {
        return new ConnectorCallView(c.getId(), c.getExecutionId(), c.getNodeId(), c.getPurpose(), c.getMethod(), c.getPath(), c.getStatusCode(), c.getOutcome(),
                c.getError(), c.getDurationMs(), c.getResponseBytes(), c.getCreatedAt());
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

}
