package com.exiwave.contacts;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ProfileUpdateFanoutTest {
    private final ContactRepository contacts = mock(ContactRepository.class);
    private final DeviceRepository devices = mock(DeviceRepository.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final ProfileUpdateFanout fanout = new ProfileUpdateFanout(contacts, devices, events);

    private static Device device(UUID id) {
        Device d = mock(Device.class);
        when(d.getId()).thenReturn(id);
        return d;
    }

    @Test
    void tellsMyDevicesAndEveryoneWhoSavedMe() {
        UUID me = UUID.randomUUID(), a = UUID.randomUUID(), b = UUID.randomUUID();
        UUID myPhone = UUID.randomUUID(), aPhone = UUID.randomUUID(), bPhone = UUID.randomUUID(), bWeb = UUID.randomUUID();
        when(contacts.findOwnerIdsByContactUserId(me)).thenReturn(List.of(a, b, a));
        List<Device> mine = List.of(device(myPhone)), aDevs = List.of(device(aPhone)), bDevs = List.of(device(bPhone), device(bWeb));
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me)).thenReturn(mine);
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(a)).thenReturn(aDevs);
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(b)).thenReturn(bDevs);

        Instant at = Instant.parse("2026-11-23T10:00:00Z");
        fanout.profileChanged(me, at);

        ArgumentCaptor<Object> c = ArgumentCaptor.forClass(Object.class);
        verify(events, times(4)).publishEvent(c.capture());
        List<DomainEvents.RealtimeFrame> frames = c.getAllValues().stream().map(DomainEvents.RealtimeFrame.class::cast).toList();
        assertThat(frames).extracting(DomainEvents.RealtimeFrame::deviceId).containsExactly(myPhone, aPhone, bPhone, bWeb);
        assertThat(frames).allSatisfy(f -> {
            assertThat(f.type()).isEqualTo("profile.updated");
            @SuppressWarnings("unchecked") Map<String, String> data = (Map<String, String>) f.payload();
            assertThat(data).containsEntry("userId", me.toString()).containsEntry("avatarUpdatedAt", at.toString());
        });
    }

    @Test
    void removedPhotoSendsEmptyTimestamp() {
        UUID me = UUID.randomUUID(), dev = UUID.randomUUID();
        when(contacts.findOwnerIdsByContactUserId(me)).thenReturn(List.of());
        List<Device> mine = List.of(device(dev));
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me)).thenReturn(mine);
        fanout.profileChanged(me, null);
        ArgumentCaptor<Object> c = ArgumentCaptor.forClass(Object.class);
        verify(events).publishEvent(c.capture());
        @SuppressWarnings("unchecked") Map<String, String> data = (Map<String, String>) ((DomainEvents.RealtimeFrame) c.getValue()).payload();
        assertThat(data.get("avatarUpdatedAt")).isEmpty();
    }

    @Test
    void neverThrowsIntoTheUpload() {
        UUID me = UUID.randomUUID();
        when(contacts.findOwnerIdsByContactUserId(any())).thenThrow(new IllegalStateException("db down"));
        fanout.profileChanged(me, Instant.now());
        verifyNoInteractions(events);
    }
}
