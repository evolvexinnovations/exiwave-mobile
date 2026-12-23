package com.exiwave.connect.org;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.OrgMember;
import com.exiwave.connect.domain.Organization;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.web.ConnectDtos.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.*;

/** Organization lifecycle (Admin Console) and organization settings (org admins). */
@Service
public class OrganizationService {
    private static final Set<String> SETTING_KEYS = Set.of("timezone", "supportEmail", "supportPhone", "website", "brandColor", "defaultLanguage");

    private final ConnectRepositories.Organizations orgs;
    private final ConnectRepositories.Members members;
    private final ConnectRepositories.Workflows workflows;
    private final ConnectRepositories.Connectors connectors;
    private final ConnectRepositories.Services services;
    private final ConnectRepositories.BusinessAccounts businessAccounts;
    private final ConnectRepositories.CatalogItems catalogItems;
    private final ConnectAccess access;
    private final MemberService memberService;
    private final AuditService audit;
    private final Clock clock;
    private final com.exiwave.connect.industry.IndustryCatalogService industries;
    private final com.exiwave.connect.trust.TrustProperties trust;
    private final com.exiwave.common.ratelimit.RateLimiter rateLimiter;

    public OrganizationService(ConnectRepositories.Organizations orgs, ConnectRepositories.Members members, ConnectRepositories.Workflows workflows,
                               ConnectRepositories.Connectors connectors, ConnectRepositories.Services services,
                               ConnectRepositories.BusinessAccounts businessAccounts, ConnectRepositories.CatalogItems catalogItems, ConnectAccess access,
                               MemberService memberService, AuditService audit, Clock clock,
                               com.exiwave.connect.industry.IndustryCatalogService industries, com.exiwave.connect.trust.TrustProperties trust,
                               com.exiwave.common.ratelimit.RateLimiter rateLimiter) {
        this.industries = industries;
        this.trust = trust;
        this.rateLimiter = rateLimiter;
        this.businessAccounts = businessAccounts;
        this.catalogItems = catalogItems;
        this.orgs = orgs;
        this.members = members;
        this.workflows = workflows;
        this.connectors = connectors;
        this.services = services;
        this.access = access;
        this.memberService = memberService;
        this.audit = audit;
        this.clock = clock;
    }

    /** Platform admins create organizations; optionally inviting the first ORG_ADMIN by phone. */
    @Transactional
    public OrgView create(AuthenticatedUser me, CreateOrg req) {
        access.requirePlatform(me);
        Instant now = clock.instant();
        Organization o = orgs.save(new Organization(req.name().trim(), uniqueSlug(req.name()), req.category(),
                req.description() == null ? "" : req.description().trim(), me.userId(), now));
        audit.recordOrg(o.getId(), me.userId(), me.deviceId(), "ORG_CREATED", "organization", o.getId().toString(), "SUCCESS", o.getName());
        if (req.adminPhoneNumber() != null && !req.adminPhoneNumber().isBlank())
            memberService.inviteAsPlatform(me, o, req.adminPhoneNumber(), OrgRole.ORG_ADMIN);
        return view(o);
    }

    /**
     * "Register your business": any signed-in ExiWave user creates an organization for their business and becomes its
     * ORG_OWNER. They can build and simulate workflows at once; nothing answers customers until ExiWave verified the
     * business (category tick, fraud checks) and a plan is paid (see TrustGate). Limited per person and rate limited.
     */
    @Transactional
    public OrgView register(AuthenticatedUser me, RegisterBusiness req) {
        if (!trust.selfRegistration()) throw ApiException.forbidden("Business registration is closed. Contact ExiWave to get your organization set up.");
        rateLimiter.check("connect:register:" + me.userId(), 5, java.time.Duration.ofDays(1));
        if (orgs.countByCreatedByAndSelfRegisteredTrue(me.userId()) >= trust.maxSelfRegistered())
            throw new ApiException(com.exiwave.common.error.ErrorCode.QUOTA_EXCEEDED, "You can register up to " + trust.maxSelfRegistered() + " businesses. Contact ExiWave for more.");
        var choice = industries.resolve(req.industryCode(), req.subIndustryCode());
        String name = req.name().trim().replaceAll("\\s+", " ");
        String website = blankToNull(req.website());
        if (website != null && !website.matches("(?i)^https://[^\\s/]+\\.[^\\s]+$")) throw ApiException.badRequest("Website must start with https://");
        Instant now = clock.instant();
        OrgCategory category = switch (choice.family()) { case GOVERNMENT -> OrgCategory.GOVERNMENT; case EDUCATION -> OrgCategory.INSTITUTION; default -> OrgCategory.BUSINESS; };
        Organization o = new Organization(name, uniqueSlug(name), category, req.description() == null ? "" : req.description().trim(), me.userId(), now);
        o.markSelfRegistered();
        o.setIndustryCodes(choice.sector().getCode(), choice.sub() == null ? null : choice.sub().getCode(), choice.family(), now);
        if (website != null) {
            String host = website.replaceFirst("(?i)^https://", "").replaceFirst("[/:?#].*$", "").toLowerCase(Locale.ROOT).replaceFirst("^www\\.", "");
            o.setAllowedLinkDomains(List.of(host), now);
            o.setProfile(choice.family(), null, website, null, null, now);
        }
        orgs.saveAndFlush(o);
        members.save(new OrgMember(o.getId(), me.userId(), OrgRole.ORG_OWNER, me.userId(), now));
        // Names that imitate banks or authorities are recorded now and shown to reviewers when the business asks for its tick.
        var flags = com.exiwave.connect.trust.FraudChecks.nameChecks(name, "", "");
        audit.recordOrg(o.getId(), me.userId(), me.deviceId(), "ORG_SELF_REGISTERED", "organization", o.getId().toString(), "SUCCESS",
                choice.sector().getCode() + (flags.isEmpty() ? "" : " flags:" + String.join(",", flags.stream().map(com.exiwave.connect.trust.FraudChecks.Finding::code).toList())));
        return view(o);
    }

    @Transactional(readOnly = true)
    public PageResponse<OrgView> list(AuthenticatedUser me, String q, OrgStatus status, OrgCategory category, int page, int size) {
        access.requirePlatform(me);
        Specification<Organization> spec = (root, cq, cb) -> {
            List<jakarta.persistence.criteria.Predicate> p = new ArrayList<>();
            if (q != null && !q.isBlank()) {
                String like = "%" + q.trim().toLowerCase().replace("%", "") + "%";
                p.add(cb.or(cb.like(cb.lower(root.get("name")), like), cb.like(cb.lower(root.get("slug")), like)));
            }
            if (status != null) p.add(cb.equal(root.get("status"), status));
            if (category != null) p.add(cb.equal(root.get("category"), category));
            return cb.and(p.toArray(new jakarta.persistence.criteria.Predicate[0]));
        };
        return PageResponse.from(orgs.findAll(spec, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "createdAt"))), this::view);
    }

    @Transactional(readOnly = true)
    public OrgView get(AuthenticatedUser me, UUID orgId) {
        return view(access.require(me, orgId, Permission.ORG_VIEW).org());
    }

    @Transactional
    public OrgView update(AuthenticatedUser me, UUID orgId, UpdateOrg req) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        Organization o = orgs.findById(ctx.orgId()).orElseThrow(() -> ApiException.notFound("Organization"));
        Instant now = clock.instant();
        o.update(req.name() == null ? null : req.name().trim(), req.category(), req.description(), now);
        if (req.settings() != null) o.setSettings(Json.write(cleanSettings(req.settings()), 4000, "Settings"), now);
        if (req.profile() != null) applyProfile(o, req.profile(), now);
        orgs.save(o);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "ORG_UPDATED", "organization", orgId.toString(), "SUCCESS",
                req.settings() != null ? "settings:" + String.join(",", req.settings().keySet()) : (req.profile() != null ? "profile" : null));
        return view(o);
    }

    private void applyProfile(Organization o, OrgProfileUpdate p, Instant now) {
        var industriesRef = this.industries;
        String logo = p.logoUrl() == null ? o.getLogoUrl() : blankToNull(p.logoUrl());
        String website = p.website() == null ? o.getWebsite() : blankToNull(p.website());
        List<String> domains = p.allowedLinkDomains() == null ? o.getAllowedLinkDomains() : com.exiwave.connect.support.LinkPolicy.normalizeDomains(p.allowedLinkDomains());
        // The logo and website are shown to customers in the app, so they obey the same https + allow-list rule as catalog links.
        com.exiwave.connect.support.LinkPolicy.requireAllowed(logo, domains, "Logo URL");
        com.exiwave.connect.support.LinkPolicy.requireAllowed(website, domains, "Website");
        String phone = p.contactPhone() == null ? o.getContactPhone() : blankToNull(p.contactPhone());
        if (phone != null && !phone.matches("^\\+[1-9][0-9]{6,14}$")) throw ApiException.badRequest("Contact phone must be in international format, e.g. +919876543210.");
        Industry family = p.industry() == null ? o.getIndustry() : p.industry();
        if (p.industryCode() != null) {
            var choice = industriesRef.resolve(p.industryCode(), p.subIndustryCode());
            o.setIndustryCodes(choice.sector().getCode(), choice.sub() == null ? null : choice.sub().getCode(), choice.family(), now);
            family = choice.family();
        }
        o.setProfile(family, logo, website,
                p.contactEmail() == null ? o.getContactEmail() : blankToNull(p.contactEmail()), phone, now);
        o.setAllowedLinkDomains(domains, now);
    }

    private static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    @Transactional
    public OrgView setStatus(AuthenticatedUser me, UUID orgId, OrgStatusChange req) {
        access.requirePlatform(me);
        Organization o = orgs.findById(orgId).orElseThrow(() -> ApiException.notFound("Organization"));
        if (o.getStatus() == req.status()) return view(o);
        o.setStatus(req.status(), clock.instant());
        orgs.save(o);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "ORG_STATUS_CHANGED", "organization", orgId.toString(), "SUCCESS",
                req.status() + (req.reason() == null ? "" : ": " + req.reason()));
        return view(o);
    }

    static Map<String, Object> cleanSettings(Map<String, Object> in) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : in.entrySet()) {
            if (!SETTING_KEYS.contains(e.getKey())) throw ApiException.badRequest("Unknown setting: " + e.getKey());
            String v = e.getValue() == null ? "" : String.valueOf(e.getValue()).trim();
            if (v.length() > 200) throw ApiException.badRequest("Setting " + e.getKey() + " is too long.");
            switch (e.getKey()) {
                case "timezone" -> { if (!v.isEmpty()) { try { ZoneId.of(v); } catch (Exception ex) { throw ApiException.badRequest("Unknown timezone."); } } }
                case "supportEmail" -> { if (!v.isEmpty() && !v.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) throw ApiException.badRequest("Support email is not valid."); }
                case "brandColor" -> { if (!v.isEmpty() && !v.matches("#[0-9a-fA-F]{6}")) throw ApiException.badRequest("Brand colour must look like #4F6BFF."); }
                case "website" -> { if (!v.isEmpty() && !v.matches("https://[^\\s]+")) throw ApiException.badRequest("Website must start with https://"); }
                default -> { }
            }
            out.put(e.getKey(), v);
        }
        return out;
    }

    public OrgView view(Organization o) {
        UUID id = o.getId();
        return new OrgView(id, o.getName(), o.getSlug(), o.getCategory(), o.getStatus(), o.getDescription(), Json.map(o.getSettings()),
                members.countByOrgIdAndStatus(id, MemberStatus.ACTIVE),
                workflows.count((r, q, cb) -> cb.and(cb.equal(r.get("orgId"), id), cb.notEqual(r.get("status"), WorkflowStatus.ARCHIVED))),
                workflows.countByOrgIdAndStatus(id, WorkflowStatus.PUBLISHED),
                connectors.count((r, q, cb) -> cb.equal(r.get("orgId"), id)),
                services.count((r, q, cb) -> cb.equal(r.get("orgId"), id)),
                o.getCreatedAt(), o.getUpdatedAt(), o.getVersion(),
                new OrgProfile(o.getIndustry(), o.getLogoUrl(), o.getWebsite(), o.getContactEmail(), o.getContactPhone(), o.getAllowedLinkDomains(),
                        o.getIndustryCode(), industries.find(o.getIndustryCode()).map(com.exiwave.connect.industry.IndustryEntry::getName).orElse(null),
                        o.getSubIndustryCode(), industries.find(o.getSubIndustryCode()).map(com.exiwave.connect.industry.IndustryEntry::getName).orElse(null),
                        o.isSelfRegistered()),
                businessAccounts.countByOrgId(id), catalogItems.countByOrgId(id));
    }

    private String uniqueSlug(String name) {
        String base = name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
        if (base.isEmpty()) base = "org";
        if (base.length() > 50) base = base.substring(0, 50);
        String slug = base;
        for (int i = 2; orgs.existsBySlug(slug); i++) slug = base + "-" + i;
        return slug;
    }

    // ------------------------------------------------------------------ delete (23 Dec, owner)

    /** Only the organization's owner (or a super admin) may delete it. */
    private com.exiwave.connect.access.OrgContext requireOwner(AuthenticatedUser me, UUID orgId) {
        var ctx = access.require(me, orgId, com.exiwave.connect.access.Permission.ORG_VIEW);
        if (ctx.role() != com.exiwave.connect.domain.ConnectEnums.OrgRole.ORG_OWNER && ctx.platformRole() != com.exiwave.connect.domain.ConnectEnums.PlatformRole.SUPER_ADMIN)
            throw new ApiException(com.exiwave.common.error.ErrorCode.PERMISSION_DENIED, "Only the organization's owner can delete it.");
        if (ctx.org().getStatus() == OrgStatus.ARCHIVED) throw ApiException.notFound("Organization");
        return ctx;
    }

    /** Paid time that has not ended yet: verification ticks (per business account) and workflow months. */
    List<com.exiwave.connect.web.ConnectDtos.ActiveSubscription> activeSubscriptions(UUID orgId, Instant now) {
        List<com.exiwave.connect.web.ConnectDtos.ActiveSubscription> out = new ArrayList<>();
        for (var b : businessAccounts.findByOrgId(orgId))
            if (b.planActive(now)) out.add(new com.exiwave.connect.web.ConnectDtos.ActiveSubscription("VERIFICATION", b.getDisplayName() + " (@" + b.getHandle() + ")", b.getPlanExpiresAt()));
        for (var w : workflows.findAll((r, q, cb) -> cb.and(cb.equal(r.get("orgId"), orgId), cb.notEqual(r.get("status"), WorkflowStatus.ARCHIVED))))
            if (w.getPlanExpiresAt() != null && w.getPlanExpiresAt().isAfter(now)) out.add(new com.exiwave.connect.web.ConnectDtos.ActiveSubscription("WORKFLOW", w.getName(), w.getPlanExpiresAt()));
        out.sort(java.util.Comparator.comparing(com.exiwave.connect.web.ConnectDtos.ActiveSubscription::paidUntil).reversed());
        return out;
    }

    /** What deleting would stop — the console shows this (and the paid time that would be lost) before asking. */
    @Transactional(readOnly = true)
    public com.exiwave.connect.web.ConnectDtos.OrgDeletionCheck deletionCheck(AuthenticatedUser me, UUID orgId) {
        var ctx = requireOwner(me, orgId);
        Instant now = clock.instant();
        return new com.exiwave.connect.web.ConnectDtos.OrgDeletionCheck(ctx.org().getName(), activeSubscriptions(orgId, now),
                (int) workflows.countByOrgIdAndStatus(orgId, WorkflowStatus.PUBLISHED), (int) businessAccounts.countByOrgId(orgId),
                (int) members.countByOrgIdAndStatus(orgId, MemberStatus.ACTIVE));
    }

    /**
     * Delete an organization (owner). Everything stops at once — business chats, workflows, forms, API keys, schedules —
     * and the organization disappears for its members. Paid time that hasn't ended is NOT refunded, so with active
     * subscriptions the owner must say so explicitly. Records the law or a dispute may need (payments, audit log,
     * verification history) are kept; nothing is hard-deleted here.
     */
    @Transactional
    public void delete(AuthenticatedUser me, UUID orgId, com.exiwave.connect.web.ConnectDtos.DeleteOrg req) {
        rateLimiter.check("connect:org-delete:" + me.userId(), 10, java.time.Duration.ofHours(1));
        var ctx = requireOwner(me, orgId);
        Organization o = ctx.org();
        if (!o.getName().trim().equalsIgnoreCase(req.confirmName().trim()))
            throw ApiException.badRequest("Type the organization's name exactly to delete it.");
        Instant now = clock.instant();
        var subs = activeSubscriptions(orgId, now);
        if (!subs.isEmpty() && !req.acknowledgeSubscriptions())
            throw ApiException.invalidState("This organization has " + subs.size() + " active subscription" + (subs.size() == 1 ? "" : "s")
                    + ". Deleting it ends them without a refund — confirm that to continue.");
        int stopped = 0;
        for (var w : workflows.findAll((r, q, cb) -> cb.and(cb.equal(r.get("orgId"), orgId), cb.notEqual(r.get("status"), WorkflowStatus.ARCHIVED)))) {
            w.setStatus(WorkflowStatus.ARCHIVED).setNextRunAt(null).setUpdatedAt(now);
            workflows.save(w);
            stopped++;
        }
        o.setStatus(OrgStatus.ARCHIVED, now);
        orgs.save(o);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "ORG_DELETED", "organization", orgId.toString(), "SUCCESS",
                "workflows stopped " + stopped + "; active subscriptions ended " + subs.size());
    }
}
