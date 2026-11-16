package com.exiwave.it;

import com.exiwave.common.events.DomainEvents;
import org.springframework.context.event.EventListener;

import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Records every push request, JVM-wide. Imported by {@link AbstractIT} so EVERY cached test context has it:
 * the business-chat poller runs in each cached context (they share one database), so a chat message may be
 * handled — and its push published — by a different context than the test that sent it.
 */
public class PushCapture {
    public static final List<DomainEvents.PushRequested> SEEN = new CopyOnWriteArrayList<>();

    @EventListener
    void on(DomainEvents.PushRequested e) { SEEN.add(e); }
}
