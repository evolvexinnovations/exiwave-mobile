package com.exiwave.identity;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.DeviceDtos.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Service
public class DeviceService {
    private static final int MAX_ONE_TIME_PREKEYS = 100;

    private final DeviceRepository devices;
    private final AuthService auth;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final ObjectMapper mapper;
    private final Clock clock;

    public DeviceService(DeviceRepository devices, AuthService auth, AuditService audit, ApplicationEventPublisher events,
                         ObjectMapper mapper, Clock clock) {
        this.devices = devices;
        this.auth = auth;
        this.audit = audit;
        this.events = events;
        this.mapper = mapper;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<DeviceView> list(AuthenticatedUser me) {
        return devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId()).stream()
                .map(d -> view(d, me)).toList();
    }

    @Transactional
    public DeviceView rename(AuthenticatedUser me, UUID deviceId, RenameRequest req) {
        Device d = own(me, deviceId);
        d.rename(req.name().trim());
        return view(devices.save(d), me);
    }

    /** Only the device itself reports its identity (hardware id, model, OS) — recorded at sign-in and app start. */
    @org.springframework.transaction.annotation.Transactional
    public DeviceView setIdentity(AuthenticatedUser me, com.exiwave.identity.dto.DeviceDtos.DeviceIdentity req) {
        Device d = own(me, me.deviceId());
        d.setIdentity(clean(req.hardwareId()), clean(req.model()), clean(req.manufacturer()), clean(req.osVersion()), java.time.Instant.now());
        if (req.appVersion() != null && !req.appVersion().isBlank()) d.touch(java.time.Instant.now(), req.appVersion().trim());
        return view(devices.save(d), me);
    }

    private static String clean(String v) {
        if (v == null) return null;
        String t = v.replaceAll("[\\p{Cntrl}]", "").trim();
        return t.isEmpty() ? null : t;
    }

    /** Only the device itself may bind a push token; another device cannot redirect pushes. */
    @Transactional
    public void setPushToken(AuthenticatedUser me, PushTokenRequest req) {
        Device d = own(me, me.deviceId());
        // A token can belong to only one device (reinstall / account switch): detach it elsewhere.
        for (Device other : devices.findByPushToken(req.pushToken())) {
            if (!other.getId().equals(d.getId())) {
                other.clearPushToken();
                devices.save(other);
            }
        }
        d.setPushToken(req.provider().toLowerCase(), req.pushToken());
        devices.save(d);
    }

    @Transactional
    public void clearPushToken(AuthenticatedUser me) {
        Device d = own(me, me.deviceId());
        d.clearPushToken();
        devices.save(d);
    }

    @Transactional
    public void revoke(AuthenticatedUser me, UUID deviceId) {
        Device d = own(me, deviceId);
        d.revoke(clock.instant());
        devices.save(d);
        auth.revokeSessionsForDevice(d.getId(), "DEVICE_REVOKED");
        audit.success(me.userId(), me.deviceId(), "DEVICE_REVOKED", "device", deviceId.toString());
        events.publishEvent(new DomainEvents.DeviceRevoked(me.userId(), deviceId));
    }

    /** Device publishes its own opaque key bundle. The server never interprets or uses the keys. */
    @Transactional
    public DeviceView publishKeys(AuthenticatedUser me, PublishKeysRequest req) {
        Device d = own(me, me.deviceId());
        List<String> otp = req.oneTimePrekeys() == null ? List.of() : req.oneTimePrekeys();
        if (otp.size() > MAX_ONE_TIME_PREKEYS) throw ApiException.badRequest("Too many one-time prekeys.");
        d.publishKeys(req.identityKey(), req.signedPrekey(), writeJson(otp));
        audit.success(me.userId(), me.deviceId(), "DEVICE_KEYS_PUBLISHED", "device", d.getId().toString());
        return view(devices.save(d), me);
    }

    @Transactional
    public int replenishOneTimePrekeys(AuthenticatedUser me, List<String> prekeys) {
        Device d = own(me, me.deviceId());
        List<String> current = new ArrayList<>(readJson(d.getOneTimePrekeys()));
        for (String p : prekeys) if (current.size() < MAX_ONE_TIME_PREKEYS) current.add(p);
        d.setOneTimePrekeys(writeJson(current));
        devices.save(d);
        return current.size();
    }

    /**
     * Key bundles of another user's active devices. Authorization (contact/privacy rules) is checked by
     * the caller (messaging). One one-time prekey is consumed per fetched device, if available.
     */
    @Transactional
    public KeyBundles fetchKeyBundles(UUID targetUserId) { return fetchKeyBundles(targetUserId, null); }

    /** As above, skipping {@code excludeDeviceId} entirely (its one-time prekeys are not consumed). */
    @Transactional
    public KeyBundles fetchKeyBundles(UUID targetUserId, UUID excludeDeviceId) {
        List<KeyBundle> out = new ArrayList<>();
        for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(targetUserId)) {
            if (d.getIdentityKey() == null || d.getId().equals(excludeDeviceId)) continue;
            List<String> otp = new ArrayList<>(readJson(d.getOneTimePrekeys()));
            String consumed = otp.isEmpty() ? null : otp.remove(0);
            if (consumed != null) {
                d.setOneTimePrekeys(writeJson(otp));
                devices.save(d);
            }
            out.add(new KeyBundle(d.getId(), d.getIdentityKey(), d.getSignedPrekey(), consumed, d.getKeyVersion()));
        }
        return new KeyBundles(targetUserId, out);
    }

    @Transactional
    public void touch(UUID deviceId) {
        devices.findById(deviceId).ifPresent(d -> { d.touch(clock.instant(), null); devices.save(d); });
    }

    private Device own(AuthenticatedUser me, UUID deviceId) {
        return devices.findByIdAndUserId(deviceId, me.userId()).filter(Device::isActive)
                .orElseThrow(() -> ApiException.notFound("Device"));
    }

    private DeviceView view(Device d, AuthenticatedUser me) {
        return new DeviceView(d.getId(), d.getName(), d.getPlatform(), d.getAppVersion(), d.getCreatedAt(), d.getLastSeenAt(),
                d.hasUsablePushToken(), d.getId().equals(me.deviceId()), d.getKeyVersion(),
                d.getModel(), d.getManufacturer(), d.getOsVersion(), d.getHardwareId());
    }

    private String writeJson(List<String> list) {
        try {
            return mapper.writeValueAsString(list);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private List<String> readJson(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return mapper.readValue(json, new TypeReference<List<String>>() {});
        } catch (JsonProcessingException e) {
            return List.of();
        }
    }
}
