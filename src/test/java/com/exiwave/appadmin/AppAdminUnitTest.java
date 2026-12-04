package com.exiwave.appadmin;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.GameType;
import org.junit.jupiter.api.Test;

import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AppAdminUnitTest {
    @Test
    void everyLiveGameHasItsOwnSwitchAndRetiredOnesDont() {
        for (GameType g : GameType.values()) assertThat(FeatureSwitches.known("GAME_" + g.name())).as(g.name()).isEqualTo(!g.isRetired());
        assertThat(AppAdminService.liveGames()).doesNotContain("QUIZ", "BLITZ").contains("LUDO", "CHESS", "SUDOKU", "TICTACTOE", "RPS");
        assertThat(FeatureSwitches.DEFS.stream().map(FeatureSwitches.Def::key).distinct().count()).isEqualTo(FeatureSwitches.DEFS.size());
    }

    @Test
    void searchTextCannotWidenTheMatch() {
        assertThat(AppAdminService.like(null)).isNull();
        assertThat(AppAdminService.like("  ")).isNull();
        assertThat(AppAdminService.like("Flat 4B")).isEqualTo("%flat 4b%");
        assertThat(AppAdminService.like("100%_off")).isEqualTo("%100\\_off%");
    }

    @Test
    void gamesAndPages() {
        assertThat(AppAdminService.parseGame(" chess ")).isEqualTo("CHESS");
        assertThatThrownBy(() -> AppAdminService.parseGame("QUIZ")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> AppAdminService.parseGame("poker")).isInstanceOf(ApiException.class);
        assertThat(AppAdminService.clampPage(-3)).isZero();
        assertThat(AppAdminService.clampPage(99_999)).isEqualTo(10_000);
        assertThat(AppAdminService.SERIES).contains("active_users", "messages_direct", "messages_group", "games_finished");
        assertThat(Arrays.asList(GameType.values())).isNotEmpty();
    }
}
