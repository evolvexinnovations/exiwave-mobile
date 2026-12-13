package com.exiwave.connect.business;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.BusinessAgentKey;
import com.exiwave.connect.domain.ConnectEnums.BusinessStatus;
import com.exiwave.connect.domain.ConnectEnums.OrgStatus;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Organization;
import com.exiwave.connect.integration.SecretCipher;
import com.exiwave.connect.web.ConnectDtos.*;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.Platform;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import com.exiwave.privacy.BasePolicy;
import com.exiwave.privacy.PolicyService;
import com.exiwave.privacy.dto.PrivacyDtos.UpdatePolicy;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;

/**
 * Business accounts: an organization's identity inside the ExiWave app (decision D-1) served by a hosted agent device
 * whose keys the backend holds (decision D-2). Creating one creates a BUSINESS app_user, its CONNECT_AGENT device with
 * published key bundle, the encrypted private keys, and a communication policy that accepts messages from anyone
 * and calls from no one.
 */
@Service
public class BusinessAccountService {
    public static final int MAX_PER_ORG = 10;
    private static final Pattern HANDLE = Pattern.compile("^[a-z0-9][a-z0-9._-]{2,29}$");
    private static final Set<String> RESERVED = Set.of("exiwave", "exi", "admin", "administrator", "support", "help", "official", "connect",
            "system", "security", "verify", "verified", "team", "staff", "root", "null", "undefined");

    private final ConnectRepositories.BusinessAccounts accounts;
    private final ConnectRepositories.AgentKeys agentKeys;
    private final ConnectRepositories.Organizations orgs;
    private final UserRepository users;
    private final DeviceRepository devices;
    private final PolicyService policies;
    private final SecretCipher cipher;
    private final ConnectAccess access;
    private final RateLimiter rateLimiter;

    // 13 Dec (owner): businesses aren't launched yet. While the "Businesses in the app" switch is off nobody can find
    // them (search, profiles, shops). Optional so tests building this by hand still work.
    private com.exiwave.appadmin.FeatureSwitches features;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setFeatureSwitches(com.exiwave.appadmin.FeatureSwitches features) { this.features = features; }
    private boolean businessesHidden() { return features != null && !features.isOn(com.exiwave.appadmin.FeatureSwitches.BUSINESSES); }
    private final AuditService audit;
    private final Clock clock;
    private final com.exiwave.connect.trust.TrustGate trust;

    public BusinessAccountService(ConnectRepositories.BusinessAccounts accounts, ConnectRepositories.AgentKeys agentKeys, ConnectRepositories.Organizations orgs,
                                  UserRepository users, DeviceRepository devices, PolicyService policies, SecretCipher cipher, ConnectAccess access,
                                  RateLimiter rateLimiter, AuditService audit, Clock clock, com.exiwave.connect.trust.TrustGate trust) {
        this.trust = trust;
        this.accounts = accounts;
        this.agentKeys = agentKeys;
        this.orgs = orgs;
        this.users = users;
        this.devices = devices;
        this.policies = policies;
        this.cipher = cipher;
        this.access = access;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.clock = clock;
    }

    // ---------------------------------------------------------------- organization side

    @Transactional(readOnly = true)
    public List<BusinessAccountView> list(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_VIEW);
        return accounts.findByOrgIdOrderByDisplayNameAsc(ctx.orgId()).stream().map(this::view).toList();
    }

    @Transactional(readOnly = true)
    public BusinessAccountView get(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_VIEW);
        return view(load(ctx, id));
    }

    @Transactional
    public BusinessAccountView create(AuthenticatedUser me, UUID orgId, CreateBusinessAccount req) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        if (ctx.org().getStatus() != OrgStatus.ACTIVE) throw ApiException.invalidState("This organization is not active.");
        if (!cipher.available())
            throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "Business accounts need the Connect secret key (exiwave.connect.secret-key) to protect their keys.");
        String handle = normalizeHandle(req.handle());
        if (accounts.findByHandleIgnoreCase(handle).isPresent()) throw new ApiException(ErrorCode.DUPLICATE_RESOURCE, "The handle @" + handle + " is taken.");
        if (accounts.countByOrgId(ctx.orgId()) >= MAX_PER_ORG) throw new ApiException(ErrorCode.QUOTA_EXCEEDED, "An organization can have at most " + MAX_PER_ORG + " business accounts.");
        Instant now = clock.instant();
        String name = req.displayName().trim();
        requireFreeName(name, null);

        User u = users.save(User.business(name, trim(req.about()), now));
        Device agent = new Device(u.getId(), "ExiWave Connect agent", Platform.CONNECT_AGENT, null, now);
        AgentKeyMaterial keys = AgentKeyMaterial.generate();
        agent.publishKeys(keys.identityKey(), keys.signedPrekey(), "[]");
        devices.save(agent);

        BusinessAccount b = BusinessAccount.create().setOrgId(ctx.orgId()).setUserId(u.getId()).setAgentDeviceId(agent.getId()).setHandle(handle)
                .setDisplayName(name).setAbout(trim(req.about())).setStatus(BusinessStatus.ACTIVE).setCreatedBy(me.userId()).setCreatedAt(now).setUpdatedAt(now)
                .setCategory(req.category() != null ? req.category() : ctx.org().getIndustry());
        saveNamed(b, name);
        agentKeys.save(new BusinessAgentKey(b.getId(), agent.getKeyVersion(), cipher.encrypt(keys.toJson()), now));

        // Customers may message the business; nobody can call it (there is no one to answer).
        policies.update(new AuthenticatedUser(u.getId(), agent.getId(), null),
                new UpdatePolicy(null, BasePolicy.NOBODY, BasePolicy.EVERYONE, "ALLOW", false, false, false, null, null, false, null, "UTC", true));

        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "BUSINESS_ACCOUNT_CREATED", "business_account", b.getId().toString(), "SUCCESS", "@" + handle);
        return view(b);
    }

    @Transactional
    public BusinessAccountView update(AuthenticatedUser me, UUID orgId, UUID id, UpdateBusinessAccount req) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessAccount b = load(ctx, id);
        if (req.expectedVersion() != null && req.expectedVersion() != b.getVersion()) throw ApiException.conflict("This business account was changed by someone else. Reload and try again.");
        if (req.status() == BusinessStatus.SUSPENDED) throw ApiException.forbidden("Only ExiWave platform administrators can suspend a business account.");
        if (b.getStatus() == BusinessStatus.SUSPENDED && req.status() != null) throw ApiException.forbidden("This business account is suspended by ExiWave.");
        Instant now = clock.instant();
        boolean renamed = req.displayName() != null && !req.displayName().trim().equals(b.getDisplayName());
        if (renamed) requireFreeName(req.displayName().trim(), b.getId());
        if (req.displayName() != null) b.setDisplayName(req.displayName().trim());
        if (req.about() != null) b.setAbout(trim(req.about()));
        if (req.status() != null) b.setStatus(req.status());
        if (req.category() != null && req.category() != b.getCategory()) {
            if (b.tickActive(now) || "PENDING".equals(b.getTickStatus()))
                throw ApiException.invalidState("The category is part of the verification. Ask for a new verification to change it.");
            b.setCategory(req.category());
        }
        // A tick vouches for a name: renaming removes it until ExiWave reviews the business again.
        if (renamed && (b.isVerified() || b.tickActive(now))) b.setTick("UNVERIFIED", null, null, now);
        b.setUpdatedAt(now);
        saveNamed(b, b.getDisplayName());
        users.findById(b.getUserId()).ifPresent(u -> { u.updateProfile(b.getDisplayName(), b.getAbout(), now); users.save(u); });
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "BUSINESS_ACCOUNT_UPDATED", "business_account", id.toString(), "SUCCESS",
                req.status() != null ? "status:" + req.status() : null);
        return view(b);
    }

    /** New signed prekey for the agent device; the previous version is kept (RETIRED) so in-flight messages still open. */
    @Transactional
    public BusinessAccountView rotateKeys(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessAccount b = load(ctx, id);
        Instant now = clock.instant();
        BusinessAgentKey current = activeKey(b.getId());
        AgentKeyMaterial next = AgentKeyMaterial.fromJson(cipher.decrypt(current.getSecretsEnc())).withNewPrekey();
        Device agent = devices.findById(b.getAgentDeviceId()).orElseThrow(() -> ApiException.notFound("Agent device"));
        agent.publishKeys(next.identityKey(), next.signedPrekey(), "[]");
        devices.save(agent);
        current.retire(now);
        agentKeys.saveAndFlush(current);
        agentKeys.save(new BusinessAgentKey(b.getId(), agent.getKeyVersion(), cipher.encrypt(next.toJson()), now));
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "BUSINESS_ACCOUNT_KEYS_ROTATED", "business_account", id.toString(), "SUCCESS", "v" + agent.getKeyVersion());
        return view(b);
    }

    // ---------------------------------------------------------------- platform admin

    @Transactional(readOnly = true)
    public PageResponse<BusinessAccountView> adminList(AuthenticatedUser me, String q, int page, int size) {
        access.requirePlatform(me);
        Page<BusinessAccount> p = accounts.findAll(search(q, false), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by("displayName")));
        return new PageResponse<>(p.getContent().stream().map(this::view).toList(), p.getNumber(), p.getSize(), p.getTotalElements(), p.getTotalPages(), p.hasNext());
    }

    @Transactional
    public BusinessAccountView verify(AuthenticatedUser me, UUID id, boolean verified) {
        access.requirePlatform(me);
        BusinessAccount b = accounts.findById(id).orElseThrow(() -> ApiException.notFound("Business account"));
        // With trust enforcement, a tick only comes from an approved verification request (fraud checks + review).
        if (verified && trust.enforced())
            throw ApiException.invalidState("Ticks are granted by approving the business's verification request (Admin → Business verification).");
        Instant now = clock.instant();
        b.setTick(verified ? "VERIFIED" : "REVOKED", verified ? now.plus(Duration.ofDays(365)) : null, me.userId(), now).setUpdatedAt(now);
        accounts.save(b);
        audit.recordOrg(b.getOrgId(), me.userId(), me.deviceId(), verified ? "BUSINESS_ACCOUNT_VERIFIED" : "BUSINESS_ACCOUNT_UNVERIFIED", "business_account", id.toString(), "SUCCESS", "@" + b.getHandle());
        return view(b);
    }

    @Transactional
    public BusinessAccountView suspend(AuthenticatedUser me, UUID id, boolean suspended) {
        access.requirePlatform(me);
        BusinessAccount b = accounts.findById(id).orElseThrow(() -> ApiException.notFound("Business account"));
        b.setStatus(suspended ? BusinessStatus.SUSPENDED : BusinessStatus.PAUSED).setUpdatedAt(clock.instant());
        accounts.save(b);
        audit.recordOrg(b.getOrgId(), me.userId(), me.deviceId(), suspended ? "BUSINESS_ACCOUNT_SUSPENDED" : "BUSINESS_ACCOUNT_UNSUSPENDED", "business_account", id.toString(), "SUCCESS", null);
        return view(b);
    }

    // ---------------------------------------------------------------- app users (directory)

    /** Verified, active businesses of active organizations — what app users can find and message. */
    @Transactional(readOnly = true)
    public PageResponse<BusinessDirectoryEntry> directory(AuthenticatedUser me, String q, int page, int size) {
        rateLimiter.check("business:search:" + me.userId(), 60, Duration.ofMinutes(1));
        if (businessesHidden()) return new PageResponse<>(List.of(), Math.max(page, 0), size, 0, 0, false);
        Page<BusinessAccount> p = accounts.findAll(search(q, true), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 50), Sort.by("displayName")));
        Map<UUID, Organization> byOrg = new HashMap<>();
        orgs.findAllById(p.getContent().stream().map(BusinessAccount::getOrgId).collect(java.util.stream.Collectors.toSet())).forEach(o -> byOrg.put(o.getId(), o));
        List<BusinessDirectoryEntry> items = p.getContent().stream().filter(b -> isListed(b, byOrg.get(b.getOrgId())))
                .map(b -> entry(b, byOrg.get(b.getOrgId()))).toList();
        return new PageResponse<>(items, p.getNumber(), p.getSize(), p.getTotalElements(), p.getTotalPages(), p.hasNext());
    }

    @Transactional(readOnly = true)
    public BusinessDirectoryEntry byHandle(AuthenticatedUser me, String handle) {
        rateLimiter.check("business:search:" + me.userId(), 60, Duration.ofMinutes(1));
        if (businessesHidden()) throw ApiException.notFound("Business");
        String h = handle == null ? "" : handle.trim().replaceFirst("^@", "");
        BusinessAccount b = accounts.findByHandleIgnoreCase(h).orElseThrow(() -> ApiException.notFound("Business"));
        Organization o = orgs.findById(b.getOrgId()).orElse(null);
        if (!isListed(b, o)) throw ApiException.notFound("Business");
        return entry(b, o);
    }

    /**
     * Is this chat partner a business account? The apps ask for every chat they show, to label business chats, show
     * the automated-assistant notice and render menus. Any business account answers (verified or not — the badge tells
     * the difference); a person's id is 404, exactly like an unknown id.
     */
    @Transactional(readOnly = true)
    public BusinessDirectoryEntry byUser(AuthenticatedUser me, UUID userId) {
        rateLimiter.check("business:by-user:" + me.userId(), 300, Duration.ofMinutes(1));
        BusinessAccount b = accounts.findByUserId(userId).orElseThrow(() -> ApiException.notFound("Business"));
        return entry(b, orgs.findById(b.getOrgId()).orElse(null));
    }

    // ---------------------------------------------------------------- runtime (Milestone 3)

    /** Decrypted key material for a key version of a business account's agent device, or null if unknown. */
    @Transactional(readOnly = true)
    public AgentKeyMaterial keyMaterial(UUID businessAccountId, int keyVersion) {
        return agentKeys.findById(new BusinessAgentKey.Key(businessAccountId, keyVersion))
                .map(k -> AgentKeyMaterial.fromJson(cipher.decrypt(k.getSecretsEnc()))).orElse(null);
    }

    // ---------------------------------------------------------------- unique names

    /** No two businesses may share a name (BusinessAccount.nameKey: case, spaces and punctuation ignored). */
    private void requireFreeName(String name, UUID self) {
        String key = BusinessAccount.nameKey(name);
        if (key == null || key.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "The business name needs at least one letter or digit.");
        accounts.findByNameKey(key).filter(o -> !o.getId().equals(self)).ifPresent(o -> {
            throw new ApiException(ErrorCode.DUPLICATE_RESOURCE, "A business called \"" + o.getDisplayName() + "\" already exists on ExiWave. Choose a different name — for example add your area or city.");
        });
    }

    /** The unique index is the last word when two people pick the same name at the same moment. */
    private void saveNamed(BusinessAccount b, String name) {
        try { accounts.saveAndFlush(b); }
        catch (org.springframework.dao.DataIntegrityViolationException e) {
            if (String.valueOf(e.getMostSpecificCause().getMessage()).contains("ux_business_account_name_key"))
                throw new ApiException(ErrorCode.DUPLICATE_RESOURCE, "A business called \"" + name + "\" already exists on ExiWave. Choose a different name — for example add your area or city.");
            throw e;
        }
    }

    /**
     * Accounts made before names had to be unique get their key once, oldest first. If an older business already holds the
     * name, the newer one keeps its name but gets a distinct key ({@code key~id}): nothing breaks, and it can't be copied again.
     */
    @org.springframework.context.event.EventListener(org.springframework.boot.context.event.ApplicationReadyEvent.class)
    @Transactional
    public void backfillNameKeys() {
        for (BusinessAccount b : accounts.findByNameKeyIsNullOrderByCreatedAtAsc()) {
            String key = BusinessAccount.nameKey(b.getDisplayName());
            if (key == null || key.isEmpty() || accounts.findByNameKey(key).isPresent()) key = (key == null ? "" : key) + "~" + b.getId();
            b.setNameKeyRaw(key.length() > 120 ? key.substring(key.length() - 120) : key);
            accounts.saveAndFlush(b);
        }
    }

    // ---------------------------------------------------------------- helpers

    static String normalizeHandle(String raw) {
        String h = raw == null ? "" : raw.trim().replaceFirst("^@", "").toLowerCase(Locale.ROOT);
        if (!HANDLE.matcher(h).matches())
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Handle must be 3–30 characters: lower-case letters, digits, dot, dash or underscore, starting with a letter or digit.");
        if (RESERVED.contains(h) || h.startsWith("exiwave")) throw new ApiException(ErrorCode.VALIDATION_FAILED, "The handle @" + h + " is reserved.");
        return h;
    }

    private static boolean isListed(BusinessAccount b, Organization o) {
        return b.isVerified() && b.getStatus() == BusinessStatus.ACTIVE && o != null && o.getStatus() == OrgStatus.ACTIVE;
    }

    private static org.springframework.data.jpa.domain.Specification<BusinessAccount> search(String q, boolean listedOnly) {
        return (r, cq, cb) -> {
            List<jakarta.persistence.criteria.Predicate> p = new ArrayList<>();
            if (listedOnly) {
                p.add(cb.isTrue(r.get("verified")));
                p.add(cb.equal(r.get("status"), BusinessStatus.ACTIVE));
            }
            if (q != null && !q.isBlank()) {
                String like = "%" + q.trim().toLowerCase(Locale.ROOT).replaceFirst("^@", "").replace("%", "").replace("_", "\\_") + "%";
                List<jakarta.persistence.criteria.Predicate> any = new ArrayList<>(List.of(
                        cb.like(cb.lower(r.get("displayName")), like), cb.like(cb.lower(r.get("handle")), like)));
                // By number: the organization's public contact phone (Settings → Profile). Spaces, dashes and the
                // country code are ignored; at least 6 digits so a short number can't list everyone.
                String digits = phoneDigits(q);
                if (digits != null) {
                    var sq = cq.subquery(UUID.class);
                    var o = sq.from(Organization.class);
                    sq.select(o.get("id")).where(cb.like(cb.function("regexp_replace", String.class, o.get("contactPhone"),
                            cb.literal("[^0-9]"), cb.literal(""), cb.literal("g")), "%" + digits + "%"));
                    any.add(r.get("orgId").in(sq));
                }
                p.add(cb.or(any.toArray(new jakarta.persistence.criteria.Predicate[0])));
            }
            return cb.and(p.toArray(new jakarta.persistence.criteria.Predicate[0]));
        };
    }

    /** The digits of a phone-number search (last 10, so "+91 62815 97586" and "06281597586" both match), or null. */
    static String phoneDigits(String q) {
        if (q == null || !q.trim().matches("[+()\\d\\s.-]+")) return null;
        String d = q.replaceAll("\\D", "");
        if (d.length() < 6) return null;
        return d.length() > 10 ? d.substring(d.length() - 10) : d;
    }

    private BusinessAccount load(OrgContext ctx, UUID id) {
        return accounts.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Business account"));
    }

    private BusinessAgentKey activeKey(UUID businessAccountId) {
        return agentKeys.findByBusinessAccountIdOrderByKeyVersionDesc(businessAccountId).stream().filter(BusinessAgentKey::isActive).findFirst()
                .orElseThrow(() -> ApiException.invalidState("This business account has no active keys."));
    }

    private BusinessAccountView view(BusinessAccount b) {
        BusinessAgentKey k = agentKeys.findByBusinessAccountIdOrderByKeyVersionDesc(b.getId()).stream().filter(BusinessAgentKey::isActive).findFirst().orElse(null);
        Instant now = clock.instant();
        return new BusinessAccountView(b.getId(), b.getOrgId(), b.getUserId(), b.getHandle(), b.getDisplayName(), b.getAbout(), b.getStatus(), b.isVerified(),
                b.getVerifiedAt(), k == null ? 0 : k.getKeyVersion(), k == null ? null : k.getCreatedAt(), b.getCreatedAt(), b.getUpdatedAt(), b.getVersion(),
                b.getCategory(), "VERIFIED".equals(b.getTickStatus()) && !b.tickActive(now) ? "EXPIRED" : b.getTickStatus(), b.getTickExpiresAt(),
                trust.subscriptionLive(b, now), b.getPlanInterval(), b.getPlanExpiresAt());
    }

    /** The tick customers see needs the approval and a live verification subscription (TrustGate.tickShown). */
    private BusinessDirectoryEntry entry(BusinessAccount b, Organization o) {
        boolean shown = trust.tickShown(b);
        return new BusinessDirectoryEntry(b.getId(), b.getUserId(), b.getHandle(), b.getDisplayName(), b.getAbout(), shown,
                o == null ? null : o.getName(), o == null ? null : o.getIndustry(), o == null ? null : o.getLogoUrl(), o == null ? null : o.getWebsite(),
                b.getStatus() == BusinessStatus.ACTIVE && o != null && o.getStatus() == OrgStatus.ACTIVE,
                shown ? b.getCategory() : null, shown && b.getCategory() != null ? com.exiwave.connect.trust.BusinessVerificationService.label(b.getCategory()) : null);
    }

    private static String trim(String s) { return s == null ? "" : s.trim(); }
}
