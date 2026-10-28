package com.exiwave.connect.ops;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.domain.ApiCredential;
import com.exiwave.connect.domain.ConnectEnums.CredentialStatus;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.web.ConnectDtos.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Organization API keys ({@code exw_live_…}). Only SHA-256(key) is stored; the key is shown once.
 * Rotation issues a new key and revokes the old one atomically. Every use is rate-limited per key.
 */
@Service
public class ApiCredentialService {
    private final ConnectRepositories.Credentials credentials;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectAccess access;
    private final UserDirectory directory;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final Clock clock;

    public ApiCredentialService(ConnectRepositories.Credentials credentials, ConnectRepositories.Organizations orgs, ConnectAccess access,
                                UserDirectory directory, RateLimiter rateLimiter, AuditService audit, Clock clock) {
        this.credentials = credentials;
        this.orgs = orgs;
        this.access = access;
        this.directory = directory;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<ApiKeyView> list(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.APIKEY_MANAGE);
        return views(credentials.findByOrgIdOrderByCreatedAtDesc(ctx.orgId()));
    }

    @Transactional(readOnly = true)
    public PageResponse<ApiKeyView> adminList(AuthenticatedUser me, CredentialStatus status, int page, int size) {
        access.requirePlatform(me);
        var p = credentials.findAll((r, q, cb) -> status == null ? cb.conjunction() : cb.equal(r.get("status"), status),
                PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "createdAt")));
        return new PageResponse<>(views(p.getContent()), p.getNumber(), p.getSize(), p.getTotalElements(), p.getTotalPages(), p.hasNext());
    }

    @Transactional
    public ApiKeyCreated create(AuthenticatedUser me, UUID orgId, CreateApiKey req) {
        OrgContext ctx = access.require(me, orgId, Permission.APIKEY_MANAGE);
        if (credentials.count((r, q, cb) -> cb.and(cb.equal(r.get("orgId"), ctx.orgId()), cb.equal(r.get("status"), CredentialStatus.ACTIVE))) >= 25)
            throw ApiException.badRequest("An organization can have at most 25 active API keys.");
        return issue(me, ctx.orgId(), req.name().trim(), req.rateLimitPerMin() == null ? 60 : req.rateLimitPerMin(), req.expiresInDays(), "API_KEY_CREATED");
    }

    @Transactional
    public ApiKeyCreated rotate(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.APIKEY_MANAGE);
        ApiCredential old = credentials.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("API key"));
        if (old.getStatus() != CredentialStatus.ACTIVE) throw ApiException.invalidState("Only active keys can be rotated.");
        old.setStatus(CredentialStatus.REVOKED).setRevokedAt(clock.instant());
        credentials.save(old);
        Integer days = old.getExpiresAt() == null ? null : (int) Math.max(1, Duration.between(old.getCreatedAt(), old.getExpiresAt()).toDays());
        return issue(me, ctx.orgId(), old.getName(), old.getRateLimitPerMin(), days, "API_KEY_ROTATED");
    }

    @Transactional
    public ApiKeyView revoke(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.APIKEY_MANAGE);
        return doRevoke(me, credentials.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("API key")));
    }

    @Transactional
    public ApiKeyView adminRevoke(AuthenticatedUser me, UUID id) {
        access.requirePlatform(me);
        return doRevoke(me, credentials.findById(id).orElseThrow(() -> ApiException.notFound("API key")));
    }

    private ApiKeyView doRevoke(AuthenticatedUser me, ApiCredential c) {
        if (c.getStatus() == CredentialStatus.REVOKED) return views(List.of(c)).get(0);
        c.setStatus(CredentialStatus.REVOKED).setRevokedAt(clock.instant());
        credentials.save(c);
        audit.recordOrg(c.getOrgId(), me.userId(), me.deviceId(), "API_KEY_REVOKED", "api_key", c.getId().toString(), "SUCCESS", c.getKeyPrefix());
        return views(List.of(c)).get(0);
    }

    private ApiKeyCreated issue(AuthenticatedUser me, UUID orgId, String name, int rate, Integer days, String action) {
        Instant now = clock.instant();
        String key = "exw_live_" + Hashing.randomToken(30).replaceAll("[^A-Za-z0-9]", "");
        ApiCredential c = ApiCredential.create().setOrgId(orgId).setName(name).setKeyPrefix(key.substring(0, 14)).setKeyHash(Hashing.sha256Hex(key))
                .setStatus(CredentialStatus.ACTIVE).setRateLimitPerMin(rate).setUseCount(0).setCreatedBy(me.userId()).setCreatedAt(now)
                .setExpiresAt(days == null ? null : now.plus(Duration.ofDays(days)));
        credentials.save(c);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), action, "api_key", c.getId().toString(), "SUCCESS", c.getKeyPrefix());
        return new ApiKeyCreated(views(List.of(c)).get(0), key);
    }

    /** Authenticates a public API call; returns the credential or throws 401/429. Usage is recorded. */
    @Transactional(noRollbackFor = ApiException.class)
    public ApiCredential authenticate(String presented) {
        if (presented == null || !presented.startsWith("exw_live_") || presented.length() > 100)
            throw new ApiException(ErrorCode.UNAUTHENTICATED, "A valid API key is required.");
        ApiCredential c = credentials.findByKeyHash(Hashing.sha256Hex(presented)).orElse(null);
        Instant now = clock.instant();
        if (c == null || c.getStatus() != CredentialStatus.ACTIVE || (c.getExpiresAt() != null && c.getExpiresAt().isBefore(now))) {
            audit.recordOrg(c == null ? null : c.getOrgId(), null, null, "API_KEY_REJECTED", "api_key", c == null ? "unknown" : c.getId().toString(), "DENIED",
                    c == null ? "unknown key" : (c.getStatus() == CredentialStatus.REVOKED ? "revoked" : "expired"));
            throw new ApiException(ErrorCode.UNAUTHENTICATED, "A valid API key is required.");
        }
        rateLimiter.check("connect:apikey:" + c.getId(), c.getRateLimitPerMin(), Duration.ofMinutes(1));
        c.setLastUsedAt(now).setUseCount(c.getUseCount() + 1);
        credentials.save(c);
        return c;
    }

    private List<ApiKeyView> views(List<ApiCredential> list) {
        Map<UUID, UserRef> refs = directory.refs(list.stream().map(ApiCredential::getCreatedBy).toList());
        Map<UUID, String> names = new HashMap<>();
        orgs.findByIdIn(list.stream().map(ApiCredential::getOrgId).distinct().toList()).forEach(o -> names.put(o.getId(), o.getName()));
        return list.stream().map(c -> new ApiKeyView(c.getId(), c.getOrgId(), names.get(c.getOrgId()), c.getName(), c.getKeyPrefix() + "…", c.getStatus(),
                c.getRateLimitPerMin(), c.getLastUsedAt(), c.getUseCount(), refs.get(c.getCreatedBy()), c.getCreatedAt(), c.getRevokedAt(), c.getExpiresAt())).toList();
    }
}
