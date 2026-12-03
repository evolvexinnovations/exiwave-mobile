package com.exiwave.contacts;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.common.security.BotUsers;
import com.exiwave.contacts.dto.ContactDtos.*;
import com.exiwave.identity.PhoneNumbers;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import com.exiwave.identity.UserService;
import com.exiwave.identity.UserState;
import com.exiwave.identity.dto.UserDtos;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Contact discovery and relationships. Contact relationships are NOT communication authorization:
 * the privacy engine decides who may call or message whom; contacts are only an input to it.
 */
@Service
public class ContactService implements RelationshipQuery, AccountDataEraser, AccountDataExporter {
    private static final int MAX_CONTACTS = 5000;

    private final ContactRepository contacts;
    private final UserBlockRepository blocks;
    private final UserRepository users;
    private final UserService userService;
    private final PhoneNumbers phones;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public ContactService(ContactRepository contacts, UserBlockRepository blocks, UserRepository users, UserService userService,
                          PhoneNumbers phones, RateLimiter rateLimiter, AuditService audit, ApplicationEventPublisher events,
                          Clock clock) {
        this.contacts = contacts;
        this.blocks = blocks;
        this.users = users;
        this.userService = userService;
        this.phones = phones;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.events = events;
        this.clock = clock;
    }

    // ------------------------------------------------------------------ discovery

    /**
     * Matches device-side digests against registered accounts. Nothing from the request is stored.
     * Rate-limited per user because the phone-number space is small enough to enumerate otherwise.
     */
    @Transactional(readOnly = true)
    public DiscoverResponse discover(AuthenticatedUser me, DiscoverRequest req) {
        rateLimiter.check("discover:user:" + me.userId(), 20, Duration.ofHours(1));
        rateLimiter.check("discover:digests:" + me.userId(), 5000, Duration.ofHours(24));
        Map<String, String> keyed = new LinkedHashMap<>();
        for (String d : req.digests()) keyed.putIfAbsent(phones.hashFromClientDigest(d), d.toLowerCase());
        List<User> found = users.findByPhoneHashIn(new ArrayList<>(keyed.keySet()));
        List<UUID> ids = found.stream().map(User::getId).toList();
        Set<UUID> already = contactsAmong(me.userId(), ids);
        List<DiscoveredContact> matches = found.stream()
                .filter(u -> u.getState() == UserState.ACTIVE && !u.getId().equals(me.userId()) && !BotUsers.isBot(u.getId()))
                .map(u -> new DiscoveredContact(keyed.get(u.getPhoneHash()), u.getId(), u.getDisplayName(), already.contains(u.getId())))
                .toList();
        // TC-324: your own number is never a "match" (you can't add or invite yourself), but say that it IS yours —
        // the phone otherwise read "no match" as "not on ExiWave" and offered to invite you.
        String self = found.stream().filter(u -> u.getId().equals(me.userId())).map(u -> keyed.get(u.getPhoneHash())).findFirst().orElse(null);
        return new DiscoverResponse(matches, self);
    }

    // ------------------------------------------------------------------ relationships

    @Transactional
    public ContactView add(AuthenticatedUser me, AddContactRequest req) {
        if (req.userId().equals(me.userId())) throw ApiException.badRequest("You cannot add yourself.");
        if (!userService.existsActive(req.userId())) throw ApiException.notFound("User");
        if (contacts.countByOwnerId(me.userId()) >= MAX_CONTACTS) throw ApiException.badRequest("Contact limit reached.");
        Contact c = contacts.findByOwnerIdAndContactUserId(me.userId(), req.userId())
                .orElseGet(() -> contacts.save(new Contact(me.userId(), req.userId(), null, clock.instant())));
        if (req.alias() != null) {
            c.setAlias(req.alias().isBlank() ? null : req.alias().trim());
            contacts.save(c);
        }
        return view(c, userService.publicProfile(c.getContactUserId(), me.userId()));
    }

    @Transactional(readOnly = true)
    public PageResponse<ContactView> list(AuthenticatedUser me, int page, int size) {
        var p = contacts.findByOwnerIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(page, Math.min(size, 200)));
        List<UUID> ids = p.getContent().stream().map(Contact::getContactUserId).toList();
        Map<UUID, UserDtos.PublicProfile> profiles = userService.publicProfiles(ids);
        Set<UUID> blocked = blockedEitherDirectionAmong(me.userId(), ids);
        return PageResponse.from(p, c -> {
            UserDtos.PublicProfile prof = profiles.get(c.getContactUserId());
            return new ContactView(c.getContactUserId(), prof == null ? "" : prof.displayName(), prof == null ? "" : userService.visibleAbout(c.getContactUserId(), me.userId(), prof.about()),
                    c.getAlias(), c.getCreatedAt(), blocked.contains(c.getContactUserId()), prof == null ? List.of() : prof.languages());
        });
    }

    @Transactional
    public void remove(AuthenticatedUser me, UUID contactUserId) {
        contacts.findByOwnerIdAndContactUserId(me.userId(), contactUserId).ifPresent(contacts::delete);
    }

    // ------------------------------------------------------------------ blocks

    @Transactional
    public void block(AuthenticatedUser me, UUID userId) {
        if (userId.equals(me.userId())) throw ApiException.badRequest("You cannot block yourself.");
        if (!users.existsById(userId)) throw ApiException.notFound("User");
        if (!blocks.existsByBlockerIdAndBlockedId(me.userId(), userId)) {
            blocks.save(new UserBlock(me.userId(), userId, clock.instant()));
            audit.success(me.userId(), me.deviceId(), "USER_BLOCKED", "user", userId.toString());
            // A block is a policy change: caches and other devices must learn about it.
            events.publishEvent(new DomainEvents.PolicyChanged(me.userId(), -1));
        }
    }

    @Transactional
    public void unblock(AuthenticatedUser me, UUID userId) {
        blocks.findByBlockerIdAndBlockedId(me.userId(), userId).ifPresent(b -> {
            blocks.delete(b);
            audit.success(me.userId(), me.deviceId(), "USER_UNBLOCKED", "user", userId.toString());
            events.publishEvent(new DomainEvents.PolicyChanged(me.userId(), -1));
        });
    }

    @Transactional(readOnly = true)
    public PageResponse<BlockView> listBlocks(AuthenticatedUser me, int page, int size) {
        var p = blocks.findByBlockerIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(page, Math.min(size, 200)));
        Map<UUID, UserDtos.PublicProfile> profiles = userService.publicProfiles(p.getContent().stream().map(UserBlock::getBlockedId).toList());
        return PageResponse.from(p, b -> new BlockView(b.getBlockedId(),
                profiles.containsKey(b.getBlockedId()) ? profiles.get(b.getBlockedId()).displayName() : "", b.getCreatedAt()));
    }

    // ------------------------------------------------------------------ RelationshipQuery

    @Override
    @Transactional(readOnly = true)
    public boolean isContact(UUID owner, UUID other) {
        return contacts.existsByOwnerIdAndContactUserId(owner, other);
    }

    @Override
    @Transactional(readOnly = true)
    public boolean isBlocked(UUID blocker, UUID blocked) {
        return blocks.existsByBlockerIdAndBlockedId(blocker, blocked);
    }

    @Override
    @Transactional(readOnly = true)
    public boolean isBlockedEitherDirection(UUID a, UUID b) {
        return blocks.existsByBlockerIdAndBlockedId(a, b) || blocks.existsByBlockerIdAndBlockedId(b, a);
    }

    @Override
    @Transactional(readOnly = true)
    public Set<UUID> contactsAmong(UUID owner, List<UUID> candidates) {
        if (candidates.isEmpty()) return Set.of();
        return new HashSet<>(contacts.filterContacts(owner, candidates));
    }

    @Override
    @Transactional(readOnly = true)
    public Set<UUID> blockedEitherDirectionAmong(UUID user, List<UUID> candidates) {
        if (candidates.isEmpty()) return Set.of();
        return blocks.findEitherDirection(user, candidates).stream()
                .map(b -> b.getBlockerId().equals(user) ? b.getBlockedId() : b.getBlockerId())
                .collect(Collectors.toSet());
    }

    // ------------------------------------------------------------------ lifecycle

    @Override
    public String domain() { return "contacts"; }

    @Override
    public void eraseUserData(UUID userId) {
        contacts.deleteAllInvolving(userId);
        blocks.deleteAllInvolving(userId);
    }

    @Override
    public Object exportUserData(UUID userId) {
        return Map.of(
                "contacts", contacts.findByOwnerIdOrderByCreatedAtDesc(userId, PageRequest.of(0, MAX_CONTACTS)).getContent().stream()
                        .map(c -> Map.of("userId", c.getContactUserId(), "alias", c.getAlias() == null ? "" : c.getAlias(), "addedAt", c.getCreatedAt())).toList(),
                "blocked", blocks.findByBlockerIdOrderByCreatedAtDesc(userId, PageRequest.of(0, MAX_CONTACTS)).getContent().stream()
                        .map(b -> Map.of("userId", b.getBlockedId(), "blockedAt", b.getCreatedAt())).toList());
    }

    private static ContactView view(Contact c, UserDtos.PublicProfile p) {
        return new ContactView(c.getContactUserId(), p.displayName(), p.about(), c.getAlias(), c.getCreatedAt(), false, p.languages());
    }
}
