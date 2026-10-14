package com.exiwave.realtime;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Keeps Redis presence alive for sockets still open on this instance (covers idle clients). */
@Component
public class PresenceRefresher {
    private final RealtimeRouter router;

    public PresenceRefresher(RealtimeRouter router) {
        this.router = router;
    }

    @Scheduled(fixedDelayString = "PT20S")
    public void refresh() {
        router.refreshPresence();
    }
}
