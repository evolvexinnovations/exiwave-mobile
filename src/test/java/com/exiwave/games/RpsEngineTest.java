package com.exiwave.games;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.engine.Outcome;
import com.exiwave.games.engine.RpsEngine;
import com.exiwave.games.engine.Side;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class RpsEngineTest {
    private final RpsEngine engine = new RpsEngine();
    private final ObjectMapper mapper = new ObjectMapper();

    private static String hand(String h) { return "{\"hand\":\"" + h + "\"}"; }

    @Test
    void resolvesEveryPairing() {
        assertThat(RpsEngine.resolve("rock", "scissors")).isEqualTo(Side.CHALLENGER);
        assertThat(RpsEngine.resolve("paper", "rock")).isEqualTo(Side.CHALLENGER);
        assertThat(RpsEngine.resolve("scissors", "paper")).isEqualTo(Side.CHALLENGER);
        assertThat(RpsEngine.resolve("scissors", "rock")).isEqualTo(Side.OPPONENT);
        assertThat(RpsEngine.resolve("rock", "paper")).isEqualTo(Side.OPPONENT);
        assertThat(RpsEngine.resolve("paper", "scissors")).isEqualTo(Side.OPPONENT);
        assertThat(RpsEngine.resolve("rock", "rock")).isNull();
    }

    @Test
    void roundRevealsOnlyWhenBothInAndHidesPendingPick() throws Exception {
        String s = engine.initialState(1, 1, 0);
        assertThat(engine.canAct(s, Side.CHALLENGER)).isTrue();
        assertThat(engine.canAct(s, Side.OPPONENT)).isTrue();
        Outcome first = engine.apply(s, Side.CHALLENGER, hand("rock"));
        assertThat(first.finished()).isFalse();
        assertThat(engine.canAct(first.stateJson(), Side.CHALLENGER)).isFalse();
        assertThatThrownBy(() -> engine.apply(first.stateJson(), Side.CHALLENGER, hand("paper"))).hasMessageContaining("already played");
        JsonNode opponentView = mapper.valueToTree(engine.view(first.stateJson(), Side.OPPONENT));
        assertThat(opponentView.get("picks").get("challenger").asText()).isEqualTo("HIDDEN");
        JsonNode challengerView = mapper.valueToTree(engine.view(first.stateJson(), Side.CHALLENGER));
        assertThat(challengerView.get("picks").get("challenger").asText()).isEqualTo("rock");

        Outcome done = engine.apply(first.stateJson(), Side.OPPONENT, hand("scissors"));
        assertThat(done.finished()).isTrue();
        assertThat(done.winner()).isEqualTo(Side.CHALLENGER);
        JsonNode st = mapper.readTree(done.stateJson());
        assertThat(st.get("lastRound").get("winner").asText()).isEqualTo("challenger");
        assertThat(st.get("picks").get("challenger").isNull()).isTrue();
    }

    @Test
    void tiesAreReplayedAndDoNotCount() throws Exception {
        String s = engine.initialState(3, 1, 0);
        s = engine.apply(s, Side.OPPONENT, hand("paper")).stateJson();
        Outcome tie = engine.apply(s, Side.CHALLENGER, hand("paper"));
        assertThat(tie.finished()).isFalse();
        JsonNode st = mapper.readTree(tie.stateJson());
        assertThat(st.get("wins").get("draws").asInt()).isEqualTo(1);
        assertThat(st.get("wins").get("challenger").asInt()).isZero();
        assertThat(st.get("round").asInt()).isEqualTo(2);
        assertThat(engine.canAct(tie.stateJson(), Side.CHALLENGER)).isTrue();
    }

    @Test
    void bestOfThreeEndsAtTwoWins() {
        String s = engine.initialState(3, 1, 0);
        s = engine.apply(s, Side.CHALLENGER, hand("rock")).stateJson();
        Outcome r1 = engine.apply(s, Side.OPPONENT, hand("paper"));   // opponent 1
        assertThat(r1.finished()).isFalse();
        s = engine.apply(r1.stateJson(), Side.CHALLENGER, hand("scissors")).stateJson();
        Outcome r2 = engine.apply(s, Side.OPPONENT, hand("paper"));   // challenger 1
        assertThat(r2.finished()).isFalse();
        s = engine.apply(r2.stateJson(), Side.OPPONENT, hand("rock")).stateJson();
        Outcome r3 = engine.apply(s, Side.CHALLENGER, hand("scissors")); // opponent 2
        assertThat(r3.finished()).isTrue();
        assertThat(r3.winner()).isEqualTo(Side.OPPONENT);
        assertThat(r3.scoreOpponent()).isEqualTo(2);
        assertThat(r3.scoreChallenger()).isEqualTo(1);
    }

    @Test
    void rejectsUnknownHand() {
        assertThatThrownBy(() -> engine.apply(engine.initialState(1, 1, 0), Side.CHALLENGER, hand("lizard"))).isInstanceOf(ApiException.class);
    }
}
