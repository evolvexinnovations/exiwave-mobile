package com.exiwave.connect.access;

import com.exiwave.common.audit.AuditService;
import com.exiwave.connect.ConnectProperties;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.exiwave.identity.PhoneNumbers;
import com.exiwave.identity.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;

/**
 * Grants SUPER_ADMIN to the numbers in {@code exiwave.connect.platform-admin-phones} once those accounts
 * exist (they sign in with OTP like everyone else). Runs periodically so a bootstrap admin who signs up
 * after deploy is picked up without a restart. Never demotes; removals are done in the Admin Console.
 */
@Component
public class PlatformAdminBootstrap {
    private static final Logger log = LoggerFactory.getLogger(PlatformAdminBootstrap.class);
    private final ConnectProperties props;
    private final PhoneNumbers phones;
    private final UserRepository users;
    private final ConnectRepositories.PlatformAdmins admins;
    private final AuditService audit;
    private final Clock clock;

    public PlatformAdminBootstrap(ConnectProperties props, PhoneNumbers phones, UserRepository users,
                                  ConnectRepositories.PlatformAdmins admins, AuditService audit, Clock clock) {
        this.props = props;
        this.phones = phones;
        this.users = users;
        this.admins = admins;
        this.audit = audit;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "PT60S", initialDelayString = "PT5S")
    @Transactional
    public void sync() {
        for (String raw : props.platformAdminPhones()) {
            if (raw == null || raw.isBlank()) continue;
            try {
                String hash = phones.hash(phones.normalize(raw.trim()).e164());
                users.findByPhoneHash(hash).ifPresent(u -> {
                    if (!admins.existsById(u.getId())) {
                        admins.save(new PlatformAdmin(u.getId(), PlatformRole.SUPER_ADMIN, null, clock.instant()));
                        audit.record(null, null, "PLATFORM_ROLE_BOOTSTRAPPED", "user", u.getId().toString(), "SUCCESS", "SUPER_ADMIN");
                    }
                });
            } catch (RuntimeException e) {
                log.warn("platform-admin bootstrap skipped an invalid number: {}", e.getClass().getSimpleName());
            }
        }
    }
}
