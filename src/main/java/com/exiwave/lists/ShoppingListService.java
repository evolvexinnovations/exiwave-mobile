package com.exiwave.lists;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.UserService;
import com.exiwave.lists.ListDtos.*;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Shopping lists. Product decision (documented in docs/PRIVACY_AND_RETENTION.md): lists are stored
 * server-side so they sync across a user's devices and can be shared with chosen people. They are
 * deleted with the account. Item additions are idempotent on {@code clientItemId}.
 */
@Service
public class ShoppingListService implements AccountDataEraser, AccountDataExporter {
    private static final int MAX_LISTS = 100;
    private static final int MAX_ITEMS = 500;

    private final ListRepositories.Lists lists;
    private final ListRepositories.Items items;
    private final ListRepositories.Shares shares;
    private final UserService users;
    private final DeviceRepository devices;
    private final CommunicationAuthorizationService authz;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public ShoppingListService(ListRepositories.Lists lists, ListRepositories.Items items, ListRepositories.Shares shares, UserService users,
                               DeviceRepository devices, CommunicationAuthorizationService authz, ApplicationEventPublisher events, Clock clock) {
        this.lists = lists;
        this.items = items;
        this.shares = shares;
        this.users = users;
        this.devices = devices;
        this.authz = authz;
        this.events = events;
        this.clock = clock;
    }

    @Transactional
    public ListView create(AuthenticatedUser me, CreateList req) {
        if (lists.countByOwnerIdAndDeletedAtIsNull(me.userId()) >= MAX_LISTS) throw ApiException.badRequest("List limit reached.");
        ShoppingList l = lists.save(new ShoppingList(me.userId(), req.name().trim(), clock.instant()));
        return view(l, me.userId());
    }

    @Transactional(readOnly = true)
    public PageResponse<ListView> mine(AuthenticatedUser me, int page, int size) {
        return PageResponse.from(lists.visibleTo(me.userId(), PageRequest.of(page, Math.min(size, 100))), l -> view(l, me.userId()));
    }

    @Transactional(readOnly = true)
    public ListDetail get(AuthenticatedUser me, UUID listId) {
        ShoppingList l = readable(me.userId(), listId);
        return new ListDetail(view(l, me.userId()), items.findByListIdAndDeletedAtIsNullOrderByCreatedAtAsc(listId).stream().map(ShoppingListService::item).toList(),
                shares.findByListId(listId).stream().map(s -> new ShareView(s.getUserId(), s.getPermission())).toList());
    }

    /** Finds the list by name (case-insensitive) for assistant actions, or the user's most recent list. */
    @Transactional(readOnly = true)
    public ShoppingList resolveForAssistant(UUID userId, String name) {
        List<ShoppingList> mine = lists.findByOwnerIdAndDeletedAtIsNull(userId);
        if (name != null) {
            for (ShoppingList l : mine) if (l.getName().equalsIgnoreCase(name.trim())) return l;
        }
        return mine.stream().max(java.util.Comparator.comparing(ShoppingList::getUpdatedAt)).orElse(null);
    }

    @Transactional
    public ListView rename(AuthenticatedUser me, UUID listId, RenameList req) {
        ShoppingList l = editable(me.userId(), listId);
        l.rename(req.name().trim(), clock.instant());
        changed(l, me.userId());
        return view(lists.save(l), me.userId());
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID listId) {
        ShoppingList l = owned(me.userId(), listId);
        l.delete(clock.instant());
        lists.save(l);
        changed(l, me.userId());
    }

    @Transactional
    public ItemView addItem(AuthenticatedUser me, UUID listId, AddItem req) {
        return item(addItemInternal(me.userId(), listId, req));
    }

    @Transactional
    public ShoppingListItem addItemInternal(UUID userId, UUID listId, AddItem req) {
        ShoppingList l = editable(userId, listId);
        if (req.clientItemId() != null && !req.clientItemId().isBlank()) {
            var existing = items.findByListIdAndClientItemId(listId, req.clientItemId());
            if (existing.isPresent()) return existing.get();
        }
        if (items.countByListIdAndDeletedAtIsNull(listId) >= MAX_ITEMS) throw ApiException.badRequest("The list is full.");
        Instant now = clock.instant();
        ShoppingListItem i = items.save(new ShoppingListItem(listId, req.clientItemId() == null || req.clientItemId().isBlank() ? null : req.clientItemId(),
                req.text().trim(), req.quantity(), userId, now));
        l.touch(now);
        lists.save(l);
        changed(l, userId);
        return i;
    }

    @Transactional
    public ItemView updateItem(AuthenticatedUser me, UUID listId, UUID itemId, UpdateItem req) {
        ShoppingList l = editable(me.userId(), listId);
        ShoppingListItem i = items.findByIdAndListId(itemId, listId).filter(x -> !x.isDeleted()).orElseThrow(() -> ApiException.notFound("Item"));
        Instant now = clock.instant();
        i.update(req.text() == null ? null : req.text().trim(), req.quantity(), req.completed(), now);
        l.touch(now);
        lists.save(l);
        changed(l, me.userId());
        return item(items.save(i));
    }

    @Transactional
    public void removeItem(AuthenticatedUser me, UUID listId, UUID itemId) {
        ShoppingList l = editable(me.userId(), listId);
        items.findByIdAndListId(itemId, listId).ifPresent(i -> { i.delete(clock.instant()); items.save(i); });
        l.touch(clock.instant());
        lists.save(l);
        changed(l, me.userId());
    }

    @Transactional
    public ShareView share(AuthenticatedUser me, UUID listId, ShareRequest req) {
        ShoppingList l = owned(me.userId(), listId);
        if (req.userId().equals(me.userId())) throw ApiException.badRequest("You already own this list.");
        if (!users.existsActive(req.userId())) throw ApiException.notFound("User");
        if (!authz.authorize(me.userId(), req.userId(), Channel.MESSAGE).authorized()) throw ApiException.forbidden("You can't share with this person right now.");
        ShoppingListShare s = shares.findById(new ShoppingListShare.Key(listId, req.userId())).orElseGet(() -> new ShoppingListShare(listId, req.userId(), req.permission(), clock.instant()));
        s.setPermission(req.permission());
        shares.save(s);
        changed(l, me.userId());
        return new ShareView(s.getUserId(), s.getPermission());
    }

    @Transactional
    public void unshare(AuthenticatedUser me, UUID listId, UUID userId) {
        ShoppingList l = lists.findById(listId).filter(x -> !x.isDeleted()).orElseThrow(() -> ApiException.notFound("List"));
        if (!l.getOwnerId().equals(me.userId()) && !userId.equals(me.userId())) throw ApiException.forbidden("Only the owner can remove sharing.");
        shares.deleteById(new ShoppingListShare.Key(listId, userId));
        changed(l, me.userId());
    }

    /** Realtime "list.changed" to every participant's devices; clients re-read the list. */
    private void changed(ShoppingList l, UUID actor) {
        Map<String, String> data = Map.of("listId", l.getId().toString(), "actorId", actor.toString());
        java.util.Set<UUID> people = new java.util.HashSet<>();
        people.add(l.getOwnerId());
        shares.findByListId(l.getId()).forEach(s -> people.add(s.getUserId()));
        for (UUID u : people) devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(u)
                .forEach(d -> events.publishEvent(new DomainEvents.RealtimeFrame(u, d.getId(), "list.changed", data)));
    }

    private ShoppingList owned(UUID userId, UUID listId) {
        ShoppingList l = lists.findById(listId).filter(x -> !x.isDeleted()).orElseThrow(() -> ApiException.notFound("List"));
        if (!l.getOwnerId().equals(userId)) throw ApiException.notFound("List");
        return l;
    }

    private ShoppingList readable(UUID userId, UUID listId) {
        ShoppingList l = lists.findById(listId).filter(x -> !x.isDeleted()).orElseThrow(() -> ApiException.notFound("List"));
        if (!l.getOwnerId().equals(userId) && shares.findById(new ShoppingListShare.Key(listId, userId)).isEmpty()) throw ApiException.notFound("List");
        return l;
    }

    private ShoppingList editable(UUID userId, UUID listId) {
        ShoppingList l = readable(userId, listId);
        if (!l.getOwnerId().equals(userId) && !shares.findById(new ShoppingListShare.Key(listId, userId)).map(ShoppingListShare::canEdit).orElse(false)) {
            throw ApiException.forbidden("You can only view this list.");
        }
        return l;
    }

    private ListView view(ShoppingList l, UUID viewer) {
        List<ShoppingListItem> its = items.findByListIdAndDeletedAtIsNullOrderByCreatedAtAsc(l.getId());
        boolean canEdit = l.getOwnerId().equals(viewer) || shares.findById(new ShoppingListShare.Key(l.getId(), viewer)).map(ShoppingListShare::canEdit).orElse(false);
        return new ListView(l.getId(), l.getOwnerId(), l.getName(), canEdit, its.size(), (int) its.stream().filter(i -> i.getCompletedAt() == null).count(),
                l.getVersion(), l.getCreatedAt(), l.getUpdatedAt());
    }

    static ItemView item(ShoppingListItem i) {
        return new ItemView(i.getId(), i.getClientItemId(), i.getText(), i.getQuantity(), i.getCompletedAt() != null, i.getCompletedAt(), i.getCreatedBy(), i.getCreatedAt(), i.getUpdatedAt());
    }

    @Override
    public String domain() { return "lists"; }

    @Override
    public void eraseUserData(UUID userId) {
        for (ShoppingList l : lists.findByOwnerIdAndDeletedAtIsNull(userId)) lists.delete(l); // cascades items and shares
        shares.deleteByUserId(userId);
    }

    @Override
    public Object exportUserData(UUID userId) {
        return Map.of("shoppingLists", lists.findByOwnerIdAndDeletedAtIsNull(userId).stream().map(l -> Map.of("id", l.getId(), "name", l.getName(),
                "items", items.findByListIdAndDeletedAtIsNullOrderByCreatedAtAsc(l.getId()).stream().map(ShoppingListService::item).toList())).toList());
    }
}
