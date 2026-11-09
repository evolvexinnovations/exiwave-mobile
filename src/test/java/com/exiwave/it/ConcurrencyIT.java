package com.exiwave.it;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Many people doing the same thing at the same moment — more of them than the DB pool has connections (10).
 *
 * <p>Guards against the pool deadlock found in QA (Nov 2026): a request that holds its connection and then needs a
 * second one (a nested REQUIRES_NEW audit write, or an AFTER_COMMIT + REQUIRES_NEW listener) blocks forever once every
 * connection is held by such a request. Before the fix: 60 sign-ins → 80 % HTTP 500, 30 senders → 65 %, 40 new groups → 75 %.</p>
 */
class ConcurrencyIT extends AbstractIT {
    private static final int PEOPLE = 32;

    private <T> List<T> allAtOnce(List<Callable<T>> jobs) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(jobs.size());
        try {
            List<Future<T>> fs = pool.invokeAll(jobs, 90, TimeUnit.SECONDS);
            List<T> out = new ArrayList<>();
            for (Future<T> f : fs) out.add(f.get());   // rethrows the first failure
            return out;
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void signInsMessagesAndGroups_allSucceed_withMoreConcurrentRequestsThanConnections() throws Exception {
        // 1) everybody signs up at once (OTP request + verify, both audited)
        List<Callable<Session>> signUps = new ArrayList<>();
        for (int i = 0; i < PEOPLE * 2; i++) signUps.add(this::signUp);
        long t0 = System.nanoTime();
        List<Session> people = allAtOnce(signUps);
        assertThat(people).hasSize(PEOPLE * 2).allSatisfy(s -> assertThat(s.token()).isNotBlank());
        assertThat(TimeUnit.NANOSECONDS.toSeconds(System.nanoTime() - t0)).as("no request waited for the pool timeout").isLessThan(60);

        List<Session> senders = people.subList(0, PEOPLE), recipients = people.subList(PEOPLE, PEOPLE * 2);
        for (int i = 0; i < PEOPLE; i++) {
            Session a = senders.get(i), b = recipients.get(i);
            putJson("/api/v1/devices/me/keys", b, Map.of("identityKey", "ik-" + i, "signedPrekey", "spk-" + i, "oneTimePrekeys", List.of())).andExpect(status(200));
            postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andReturn();
            postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andReturn();
        }

        // 2) every sender messages their recipient at once (each send queues a push after commit)
        List<Callable<Integer>> sends = new ArrayList<>();
        for (int i = 0; i < PEOPLE; i++) {
            Session a = senders.get(i), b = recipients.get(i);
            sends.add(() -> {
                Map<String, Object> per = new HashMap<>();
                data(getAs("/api/v1/messages/keys/" + b.userId(), a).andExpect(status(200)).andReturn()).get("devices")
                        .forEach(d -> per.put(d.get("deviceId").asText(), "c2VhbGVk"));
                return postJson("/api/v1/messages/direct", a, Map.of("recipientUserId", b.userId(), "clientMessageId", "cc-" + UUID.randomUUID(),
                        "contentType", "text", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)).andReturn().getResponse().getStatus();
            });
        }
        assertThat(allAtOnce(sends)).as("HTTP status of each send").containsOnly(200);

        // 3) every sender creates a group with their recipient at once (group events go to every member)
        List<Callable<Integer>> groups = new ArrayList<>();
        for (int i = 0; i < PEOPLE; i++) {
            Session a = senders.get(i), b = recipients.get(i);
            int n = i;
            groups.add(() -> postJson("/api/v1/groups", a, Map.of("name", "Load " + n, "inviteUserIds", List.of(b.userId()))).andReturn().getResponse().getStatus());
        }
        assertThat(allAtOnce(groups)).as("HTTP status of each group creation").containsOnly(200);
    }
}
