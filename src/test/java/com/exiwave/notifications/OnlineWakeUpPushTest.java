package com.exiwave.notifications;

import com.exiwave.notifications.push.ExpoPushProvider;
import org.junit.jupiter.api.Test;

import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A phone whose app was just backgrounded still looks online to the server, so it only got the realtime frame that the
 * frozen app never handled. Chat pushes to an "online" device therefore become the silent wake-up (no banner); calls and
 * the business alerts keep their own push; other types are still skipped while online.
 */
class OnlineWakeUpPushTest {
    @Test
    void onlineDevice_chatMessageGetsSilentWakeUpInsteadOfNothingOrABanner() {
        assertThat(NotificationService.typeForDevice("message.new", () -> true)).isEqualTo(ExpoPushProvider.SILENT_SYNC_TYPE);
        assertThat(NotificationService.typeForDevice("message.sync", () -> true)).isEqualTo("message.sync");   // muted chat / control envelope
    }

    @Test
    void offlineDevice_getsThePushAsRequested() {
        assertThat(NotificationService.typeForDevice("message.new", () -> false)).isEqualTo("message.new");
        assertThat(NotificationService.typeForDevice("message.sync", () -> false)).isEqualTo("message.sync");
        assertThat(NotificationService.typeForDevice("status.like", () -> false)).isEqualTo("status.like");
        assertThat(NotificationService.typeForDevice("group.added", () -> false)).isEqualTo("group.added");
    }

    @Test
    void callsAndBusinessAlertsAlwaysPush_withoutAPresenceLookup() {
        AtomicInteger lookups = new AtomicInteger();
        for (String t : new String[]{"call.incoming", "call.group", "call.cancelled", "call.missed", "business.handoff", "connect.notify"}) {
            assertThat(NotificationService.typeForDevice(t, () -> { lookups.incrementAndGet(); return true; })).isEqualTo(t);
        }
        assertThat(lookups).hasValue(0);
    }

    @Test
    void onlineDevice_otherTypesAreStillSkipped() {
        assertThat(NotificationService.typeForDevice("status.like", () -> true)).isNull();
        assertThat(NotificationService.typeForDevice("group.added", () -> true)).isNull();
    }

    @Test
    void channelAndCircleUpdatesPushEvenWhenTheDeviceLooksOnline() {
        // 30 Dec (owner): no notification for circles and channels — they used to be skipped while "online".
        for (String t : new String[]{"channel.post", "channel.status", "circle.announcement", "circle.item-created", "circle.added", "circle.invite"}) {
            assertThat(NotificationService.typeForDevice(t, () -> true)).as(t).isEqualTo(t);
        }
    }
}
