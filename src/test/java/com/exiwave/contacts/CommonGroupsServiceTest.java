package com.exiwave.contacts;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class CommonGroupsServiceTest {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final CommonGroupsService service = new CommonGroupsService(jdbc);

    @Test
    @SuppressWarnings("unchecked")
    void asksForGroupsWithBothMembers() {
        UUID me = UUID.randomUUID(), other = UUID.randomUUID(), g = UUID.randomUUID();
        when(jdbc.query(eq(CommonGroupsService.SQL), any(RowMapper.class), eq(me), eq(other), eq(CommonGroupsService.MAX)))
                .thenReturn(List.of(new CommonGroupsService.CommonGroup(g, "Evolve X Innovations")));
        assertThat(service.between(me, other)).extracting(CommonGroupsService.CommonGroup::name).containsExactly("Evolve X Innovations");
        assertThat(CommonGroupsService.SQL).contains("a.user_id = ?").contains("b.user_id = ?").contains("deleted_at is null");
    }

    @Test
    void selfOrMissingIsEmptyWithoutQuery() {
        UUID me = UUID.randomUUID();
        assertThat(service.between(me, me)).isEmpty();
        assertThat(service.between(me, null)).isEmpty();
        verifyNoInteractions(jdbc);
    }
}
