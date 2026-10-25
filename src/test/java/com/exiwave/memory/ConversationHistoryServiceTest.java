package com.exiwave.memory;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.*;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ConversationHistoryServiceTest {
    @Mock MemoryRepositories.Turns turns;
    @Mock MemoryService memory;
    private final Instant now = Instant.parse("2026-10-25T10:00:00Z");
    private final UUID uid = UUID.randomUUID();

    @Test
    void memoryOffStoresAndSearchesNothing() {
        when(memory.isEnabled(uid)).thenReturn(false);
        var s = new ConversationHistoryService(turns, memory, Clock.fixed(now, ZoneOffset.UTC));
        assertThat(s.record(uid, "user", "hello")).isFalse();
        assertThat(s.search(uid, "hello", 7)).isEmpty();
        assertThat(s.recent(uid, 10)).isEmpty();
        verifyNoInteractions(turns);
    }

    @Test
    void memoryOnStoresTruncatedTurnsTrimsAndSearchesWithinWindow() {
        when(memory.isEnabled(uid)).thenReturn(true);
        when(turns.countByUserId(uid)).thenReturn(230L);
        when(turns.search(eq(uid), eq("vendor B"), any(), eq(30))).thenReturn(List.of(new MemoryEntities.Turn(uid, "user", "go with vendor B", now.minusSeconds(86400))));
        var s = new ConversationHistoryService(turns, memory, Clock.fixed(now, ZoneOffset.UTC));

        assertThat(s.record(uid, "assistant", "x".repeat(2500))).isTrue();
        ArgumentCaptor<MemoryEntities.Turn> cap = ArgumentCaptor.forClass(MemoryEntities.Turn.class);
        verify(turns).save(cap.capture());
        assertThat(cap.getValue().getContent()).hasSize(2000);
        assertThat(cap.getValue().getRole()).isEqualTo("assistant");
        verify(turns).trim(uid, ConversationHistoryService.KEEP);

        var hits = s.search(uid, "vendor B", 200);   // window clamped to 90 days
        assertThat(hits).hasSize(1);
        assertThat(hits.get(0).content()).isEqualTo("go with vendor B");
        verify(turns).search(uid, "vendor B", now.minus(Duration.ofDays(90)), 30);
        assertThat(s.purgeOld()).isZero();
        verify(turns).deleteOlderThan(now.minus(ConversationHistoryService.RETENTION));
    }
}
