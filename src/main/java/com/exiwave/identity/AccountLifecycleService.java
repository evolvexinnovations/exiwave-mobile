package com.exiwave.identity;

import com.exiwave.common.audit.AuditEventRepository;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import com.exiwave.common.security.AuthenticatedUser;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Account state: suspension (operator action), deletion request with a grace period, and the
 * final purge that erases every domain's data for the user. The user row itself is anonymised and
 * kept so historic foreign keys (group membership history, reports filed against the account)
 * remain consistent.
 */
@Service
public class AccountLifecycleService {
    private static final Logger log = LoggerFactory.getLogger(AccountLifecycleService.class);

    private final UserRepository users;
    private final DeviceRepository devices;
    private final AuthService auth;
    private final AuditService audit;
    private final AuditEventRepository auditEvents;
    private final List<AccountDataEraser> erasers;
    private final List<AccountDataExporter> exporters;
    private final ApplicationEventPublisher events;
    private final ExiWaveProperties props;
    private final Clock clock;

    public AccountLifecycleService(UserRepository users, DeviceRepository devices, AuthService auth, AuditService audit,
                                   AuditEventRepository auditEvents, List<AccountDataEraser> erasers,
                                   List<AccountDataExporter> exporters, ApplicationEventPublisher events,
                                   ExiWaveProperties props, Clock clock) {
        this.users = users;
        this.devices = devices;
        this.auth = auth;
        this.audit = audit;
        this.auditEvents = auditEvents;
        this.erasers = erasers;
        this.exporters = exporters;
        this.events = events;
        this.props = props;
        this.clock = clock;
    }

    @Transactional
    public Instant requestDeletion(AuthenticatedUser me) {
        User u = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        if (u.getState() != UserState.ACTIVE) throw ApiException.invalidState("The account is not active.");
        Instant now = clock.instant();
        u.setState(UserState.DELETION_REQUESTED, now);
        users.save(u);
        auth.revokeAllSessions(me.userId(), "DELETION_REQUESTED", null);
        audit.success(me.userId(), me.deviceId(), "ACCOUNT_DELETION_REQUESTED", "user", me.userId().toString());
        events.publishEvent(new DomainEvents.AccountStateChanged(me.userId(), "DELETION_REQUESTED"));
        return now.plus(props.retention().deletionGrace());
    }

    @Transactional
    public void suspend(UUID userId, boolean suspended, String reason) {
        User u = users.findById(userId).orElseThrow(() -> ApiException.notFound("User"));
        if (u.getState() == UserState.DELETED) throw ApiException.invalidState("The account is deleted.");
        Instant now = clock.instant();
        u.setState(suspended ? UserState.SUSPENDED : UserState.ACTIVE, now);
        users.save(u);
        if (suspended) auth.revokeAllSessions(userId, "ACCOUNT_SUSPENDED", null);
        audit.record(null, null, suspended ? "ACCOUNT_SUSPENDED" : "ACCOUNT_UNSUSPENDED", "user", userId.toString(), "SUCCESS", reason);
        events.publishEvent(new DomainEvents.AccountStateChanged(userId, u.getState().name()));
    }

    /**
     * 23 Dec (owner): Admin Console → Users → Remove. The account is closed now (sessions revoked, hidden like an
     * account whose owner asked to delete it) and erased by the retention job after the usual grace period, unless an
     * administrator reinstates it first.
     */
    @Transactional
    public Instant removeByAdmin(UUID userId, String reason) {
        User u = users.findById(userId).orElseThrow(() -> ApiException.notFound("User"));
        if (u.getState() == UserState.DELETED) throw ApiException.invalidState("The account is deleted.");
        Instant now = clock.instant();
        u.setState(UserState.DELETION_REQUESTED, now);
        users.save(u);
        auth.revokeAllSessions(userId, "ACCOUNT_REMOVED_BY_ADMIN", null);
        audit.record(null, null, "ACCOUNT_REMOVED_BY_ADMIN", "user", userId.toString(), "SUCCESS", reason);
        events.publishEvent(new DomainEvents.AccountStateChanged(userId, "DELETION_REQUESTED"));
        return now.plus(props.retention().deletionGrace());
    }

    /** Runs the irreversible purge for one account. */
    @Transactional
    public void purge(UUID userId) {
        User u = users.findById(userId).orElseThrow(() -> ApiException.notFound("User"));
        if (u.getState() == UserState.DELETED) return;
        Instant now = clock.instant();
        for (AccountDataEraser e : erasers) {
            e.eraseUserData(userId);
            log.info("erased domain={} user={}", e.domain(), userId);
        }
        for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(userId)) {
            d.revoke(now);
            devices.save(d);
        }
        auth.revokeAllSessions(userId, "ACCOUNT_DELETED", null);
        auditEvents.anonymizeActor(userId);
        u.anonymize(now);
        users.save(u);
        audit.record(null, null, "ACCOUNT_PURGED", "user", userId.toString(), "SUCCESS", null);
        events.publishEvent(new DomainEvents.AccountStateChanged(userId, "DELETED"));
    }

    /** Called by the retention job. */
    @Transactional
    public int purgeDueAccounts(int batch) {
        Instant cutoff = clock.instant().minus(props.retention().deletionGrace());
        List<User> due = users.findDueForDeletion(cutoff, PageRequest.of(0, batch));
        for (User u : due) purge(u.getId());
        return due.size();
    }

    /** Everything the server holds about the user, as a map of domain -> records. */
    @Transactional(readOnly = true)
    public Map<String, Object> export(AuthenticatedUser me) {
        Map<String, Object> out = new LinkedHashMap<>();
        User u = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        out.put("account", Map.of("id", u.getId(), "displayName", u.getDisplayName(), "about", u.getAbout(),
                "phoneRegion", u.getPhoneRegion() == null ? "" : u.getPhoneRegion(), "state", u.getState().name(),
                "createdAt", u.getCreatedAt()));
        out.put("devices", devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId()).stream()
                .map(d -> Map.of("id", d.getId(), "name", d.getName(), "platform", d.getPlatform().name(),
                        "createdAt", d.getCreatedAt())).toList());
        for (AccountDataExporter e : exporters) out.put(e.domain(), e.exportUserData(me.userId()));
        audit.success(me.userId(), me.deviceId(), "ACCOUNT_EXPORTED", "user", me.userId().toString());
        return out;
    }
}
