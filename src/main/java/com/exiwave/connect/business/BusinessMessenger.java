package com.exiwave.connect.business;

import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.BusinessAgentKey;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.support.Json;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.messaging.MessagingService;
import com.exiwave.messaging.dto.MessagingDtos.SendDirectRequest;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * The hosted agent's crypto and transport: opens messages customers sealed to a business account's agent device and
 * seals the business's replies to each of the customer's devices (X3DH + secretbox, byte-compatible with the apps),
 * then sends them through the normal messaging pipeline — so the customer's privacy policy, blocks, queues,
 * receipts and push all apply exactly as for a person.
 */
@Component
public class BusinessMessenger {
    private static final Logger log = LoggerFactory.getLogger(BusinessMessenger.class);
    /** Same marker the apps put in the shared ciphertext field when every device gets its own ciphertext. */
    public static final String E2EE_MARKER = Base64.getEncoder().encodeToString("e2ee".getBytes(StandardCharsets.UTF_8));

    /** What the agent device needs: its principal, the receive keys (by prekey version) and the send identity. */
    public record Agent(BusinessAccount account, AuthenticatedUser principal, X3dh.ReceiverKeys receive, X3dh.SenderIdentity send) {}

    public enum Outcome { SENT, NOT_ALLOWED, NO_DEVICES }

    private final BusinessAccountService accounts;
    private final ConnectRepositories.AgentKeys agentKeys;
    private final DeviceRepository devices;
    private final MessagingService messaging;
    private final CommunicationAuthorizationService authz;
    private final Clock clock;
    private final MeterRegistry metrics;

    public BusinessMessenger(BusinessAccountService accounts, ConnectRepositories.AgentKeys agentKeys, DeviceRepository devices, MessagingService messaging,
                             CommunicationAuthorizationService authz, Clock clock, MeterRegistry metrics) {
        this.accounts = accounts;
        this.agentKeys = agentKeys;
        this.devices = devices;
        this.messaging = messaging;
        this.authz = authz;
        this.clock = clock;
        this.metrics = metrics;
    }

    public Agent agent(BusinessAccount b) {
        BusinessAgentKey active = agentKeys.findByBusinessAccountIdOrderByKeyVersionDesc(b.getId()).stream().filter(BusinessAgentKey::isActive).findFirst()
                .orElseThrow(() -> new IllegalStateException("business account " + b.getId() + " has no active agent key"));
        AgentKeyMaterial current = accounts.keyMaterial(b.getId(), active.getKeyVersion());
        Map<Integer, byte[]> spk = new HashMap<>();
        spk.put(active.getKeyVersion(), current.spkSecret());
        X3dh.ReceiverKeys receive = new X3dh.ReceiverKeys(current.ikBoxSecret(), kv -> spk.computeIfAbsent(kv, v -> {
            AgentKeyMaterial m = accounts.keyMaterial(b.getId(), v);
            return m == null ? null : m.spkSecret();
        }));
        return new Agent(b, new AuthenticatedUser(b.getUserId(), b.getAgentDeviceId(), null), receive, current.sender());
    }

    /** Plain-text JSON body of a message sealed to the agent device, or null when it can't be opened. */
    public String open(Agent agent, String ciphertext) {
        String plain = ciphertext == null ? null : X3dh.open(agent.receive(), ciphertext);
        if (plain == null) metrics.counter("exiwave.connect.chat.undecryptable").increment();
        return plain;
    }

    /**
     * Sends {@code bodies} (ExiWave message bodies, see the apps' MessageBody) in order. Joins the caller's
     * transaction; authorization is checked first so a refusal never marks the transaction rollback-only.
     */
    public Outcome send(Agent agent, UUID customerId, List<Map<String, Object>> bodies) {
        if (bodies.isEmpty()) return Outcome.SENT;
        UUID biz = agent.account().getUserId();
        if (!authz.authorize(biz, customerId, Channel.MESSAGE).authorized()) {
            metrics.counter("exiwave.connect.chat.reply_refused").increment();
            return Outcome.NOT_ALLOWED;
        }
        List<X3dh.Bundle> bundles = new ArrayList<>();
        // Read-only: the agent does not take the customer's one-time prekeys (they stay for people the customer talks to,
        // and taking one writes the device row, racing the customer's own sync). X3DH stays sound without them: every
        // message still gets a fresh ephemeral key.
        for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(customerId)) {
            if (d.getIdentityKey() == null || d.getSignedPrekey() == null) continue;
            try {
                bundles.add(X3dh.Bundle.parse(d.getId().toString(), d.getIdentityKey(), d.getSignedPrekey(), null, d.getKeyVersion()));
            } catch (IllegalArgumentException e) {
                log.debug("skipping device {} with malformed keys", d.getId());
            }
        }
        if (bundles.isEmpty()) return Outcome.NO_DEVICES;
        Instant base = clock.instant();
        int i = 0;
        for (Map<String, Object> b : bodies) {
            Map<String, Object> body = new LinkedHashMap<>(b);
            body.put("sentAt", base.plusMillis(i++).toString()); // distinct, ordered timestamps keep the bubbles in order
            String plain = Json.write(body);
            Map<UUID, String> perDevice = new LinkedHashMap<>();
            for (X3dh.Bundle bundle : bundles) {
                try {
                    perDevice.put(UUID.fromString(bundle.deviceId()), X3dh.seal(agent.send(), bundle, plain));
                } catch (IllegalArgumentException e) {
                    log.debug("skipping device {}: {}", bundle.deviceId(), e.getMessage());
                }
            }
            if (perDevice.isEmpty()) return Outcome.NO_DEVICES;
            messaging.sendDirect(agent.principal(), new SendDirectRequest(customerId, "cx-" + UUID.randomUUID(), "text", null, E2EE_MARKER, perDevice, null));
        }
        metrics.counter("exiwave.connect.chat.sent").increment(bodies.size());
        return Outcome.SENT;
    }
}
