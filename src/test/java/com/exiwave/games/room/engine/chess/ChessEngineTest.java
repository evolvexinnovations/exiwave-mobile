package com.exiwave.games.room.engine.chess;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.engine.RoomEngine.Result;
import com.exiwave.games.room.engine.RoomEngine.Seat;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ChessEngineTest {
    private final ChessEngine engine = new ChessEngine();
    private final Instant t0 = Instant.parse("2026-10-26T09:00:00Z");
    private final List<Seat> seats = List.of(new Seat(0, UUID.randomUUID(), null), new Seat(1, UUID.randomUUID(), null));

    private String start() { return engine.init(seats, "CLASSIC", 7L, t0); }
    private static String mv(String from, String to) { return "{\"from\":\"" + from + "\",\"to\":\"" + to + "\"}"; }
    private JsonNode view(String state, int seat) { return Json.MAPPER.valueToTree(engine.view(state, seat)); }

    /** Plays a line of coordinate moves alternating seats, each {@code stepMs} apart. */
    private String play(String state, long stepMs, String... moves) {
        Instant now = t0;
        for (String m : moves) {
            now = now.plusMillis(stepMs);
            int seat = Fen.parse(Json.read(state).path("fen").asText()).side() == Board.WHITE ? 0 : 1;
            String promo = m.length() > 4 ? ",\"promotion\":\"" + m.charAt(4) + "\"" : "";
            state = engine.apply(state, seat, "{\"from\":\"" + m.substring(0, 2) + "\",\"to\":\"" + m.substring(2, 4) + "\"" + promo + "}", now);
        }
        return state;
    }

    @Test
    void initialViewShowsLegalMovesForWhiteOnly() {
        String s = start();
        assertThat(engine.canAct(s, 0)).isTrue();
        assertThat(engine.canAct(s, 1)).isFalse();
        assertThat(engine.canAct(s, 2)).isFalse();
        JsonNode w = view(s, 0), b = view(s, 1);
        assertThat(w.get("fen").asText()).isEqualTo(Fen.START);
        assertThat(w.get("turn").asText()).isEqualTo("w");
        assertThat(w.get("mySide").asText()).isEqualTo("w");
        assertThat(b.get("mySide").asText()).isEqualTo("b");
        assertThat(w.get("legal").size()).isEqualTo(10);                       // 8 pawns + 2 knights
        assertThat(w.get("legal").get("e2")).hasSize(2);
        assertThat(b.get("legal").isEmpty()).isTrue();
        assertThat(w.get("clocks").get("w").asLong()).isEqualTo(ChessEngine.BANK_MS);
        assertThat(w.get("turnStartedAt").asLong()).isEqualTo(t0.toEpochMilli());
        assertThat(w.get("inCheck").asBoolean()).isFalse();
        assertThat(w.get("result").isNull()).isTrue();
        assertThat(w.get("drawOffer").isNull()).isTrue();
        assertThat(engine.result(s)).isEmpty();
        assertThat(view(s, 5).get("mySide").isNull()).isTrue();
    }

    @Test
    void illegalMovesAndWrongTurnsAreRejected() {
        String s = start();
        assertThatThrownBy(() -> engine.apply(s, 1, mv("e7", "e5"), t0)).isInstanceOf(ApiException.class).hasMessageContaining("Not your turn");
        assertThatThrownBy(() -> engine.apply(s, 0, mv("e2", "e5"), t0)).hasMessageContaining("Illegal move");
        assertThatThrownBy(() -> engine.apply(s, 0, mv("e7", "e5"), t0)).hasMessageContaining("Illegal move");
        assertThatThrownBy(() -> engine.apply(s, 0, mv("z9", "e5"), t0)).hasMessageContaining("a1–h8");
        assertThatThrownBy(() -> engine.apply(s, 0, "{\"from\":\"e2\",\"to\":\"e4\",\"promotion\":\"k\"}", t0)).hasMessageContaining("promotion");
        assertThatThrownBy(() -> engine.apply(s, 0, "{\"hello\":1}", t0)).hasMessageContaining("Send");
        assertThatThrownBy(() -> engine.apply(s, 3, mv("e2", "e4"), t0)).hasMessageContaining("not playing");
        assertThat(engine.tick(s, t0.plusSeconds(5))).isSameAs(s);                 // nothing to do: same string
    }

    @Test
    void movesUpdateFenSanClocksAndCaptures() {
        String s = play(start(), 2_000, "e2e4", "d7d5", "e4d5");
        ObjectNode st = Json.read(s);
        JsonNode v = view(s, 1);
        assertThat(v.get("moves")).extracting(JsonNode::asText).containsExactly("e4", "d5", "exd5");
        assertThat(v.get("ply").asInt()).isEqualTo(3);
        assertThat(v.get("turn").asText()).isEqualTo("b");
        assertThat(v.get("lastMove").get("san").asText()).isEqualTo("exd5");
        assertThat(v.get("captured").get("w")).extracting(JsonNode::asText).containsExactly("p");
        assertThat(v.get("captured").get("b")).isEmpty();
        // white moved twice, 2 s each: 600 000 - 2 000 + 5 000 - 2 000 + 5 000
        assertThat(v.get("clocks").get("w").asLong()).isEqualTo(606_000);
        assertThat(v.get("clocks").get("b").asLong()).isEqualTo(603_000);
        assertThat(v.get("turnStartedAt").asLong()).isEqualTo(t0.plusMillis(6_000).toEpochMilli());
        assertThat(st.get("keys")).hasSize(1);                                    // a capture resets the repetition window
        assertThat(engine.canAct(s, 1)).isTrue();
        assertThat(v.get("legal").get("d8")).extracting(JsonNode::asText).contains("d5");
    }

    @Test
    void checkmateEndsTheGameForTheMover() {
        String s = play(start(), 1_000, "f2f3", "e7e5", "g2g4", "d8h4");
        JsonNode v = view(s, 0);
        assertThat(v.get("inCheck").asBoolean()).isTrue();
        assertThat(v.get("result").get("winner").asText()).isEqualTo("b");
        assertThat(v.get("result").get("reason").asText()).isEqualTo("checkmate");
        assertThat(v.get("moves").get(3).asText()).isEqualTo("Qh4#");
        assertThat(v.get("legal").isEmpty()).isTrue();
        Result r = engine.result(s).orElseThrow();
        assertThat(r.ranking()).containsExactly(1, 0);
        assertThat(r.ranks()).containsEntry(1, 1).containsEntry(0, 2);
        assertThat(r.scores()).containsEntry(1, 1).containsEntry(0, 0);
        assertThat(engine.canAct(s, 0)).isFalse();
        assertThatThrownBy(() -> engine.apply(s, 0, mv("e1", "f2"), t0)).hasMessageContaining("over");
    }

    @Test
    void stalemateAndInsufficientMaterialAreDraws() {
        // engine state with a hand-made position: white king + queen vs lone king, one move from stalemate
        ObjectNode st = Json.read(start());
        st.put("fen", "7k/8/6K1/8/8/8/8/5Q2 w - - 0 1");
        String s = engine.apply(Json.write(st), 0, mv("f1", "f7"), t0);
        assertThat(view(s, 1).get("result").get("reason").asText()).isEqualTo("stalemate");
        assertThat(view(s, 1).get("result").get("winner").isNull()).isTrue();
        Result r = engine.result(s).orElseThrow();
        assertThat(r.ranks()).containsEntry(0, 1).containsEntry(1, 1);
        assertThat(r.scores().values()).containsOnly(0);

        st.put("fen", "7k/8/8/8/2n5/8/8/5B1K w - - 0 1");
        String taken = engine.apply(Json.write(st), 0, mv("f1", "c4"), t0);
        assertThat(view(taken, 0).get("result").get("reason").asText()).isEqualTo("insufficient_material");
    }

    @Test
    void threefoldRepetitionAndFiftyMovesDraw() {
        // knights out and back three times: the start position occurs 1 + 2 more times → third occurrence after the second cycle
        String s = play(start(), 1_000, "g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1", "f6g8");
        assertThat(view(s, 0).get("result").get("reason").asText()).isEqualTo("threefold");
        ObjectNode st = Json.read(start());
        st.put("fen", "4k3/8/8/8/8/8/8/R3K3 w - - 99 80");
        String fifty = engine.apply(Json.write(st), 0, mv("a1", "b1"), t0);
        assertThat(view(fifty, 0).get("result").get("reason").asText()).isEqualTo("fifty_moves");
        assertThat(view(fifty, 0).get("halfmoveClock").asInt()).isEqualTo(100);
    }

    @Test
    void castlingEnPassantAndPromotionGoThroughThePayload() {
        String s = play(start(), 1_000, "e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6", "e1g1");
        JsonNode v = view(s, 1);
        assertThat(v.get("moves").get(6).asText()).isEqualTo("O-O");
        assertThat(v.get("fen").asText()).startsWith("r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 b");
        String ep = play(start(), 1_000, "e2e4", "a7a6", "e4e5", "d7d5", "e5d6");
        assertThat(view(ep, 0).get("moves").get(4).asText()).isEqualTo("exd6");
        ObjectNode st = Json.read(start());
        st.put("fen", "8/4P3/8/8/8/8/8/k6K w - - 0 1");
        String promoted = engine.apply(Json.write(st), 0, "{\"from\":\"e7\",\"to\":\"e8\",\"promotion\":\"n\"}", t0);
        assertThat(view(promoted, 0).get("fen").asText()).startsWith("4N3/8");
        assertThat(view(promoted, 0).get("moves").get(0).asText()).isEqualTo("e8=N");
        String queened = engine.apply(Json.write(st), 0, mv("e7", "e8"), t0);          // default queen
        assertThat(view(queened, 0).get("fen").asText()).startsWith("4Q3/8");
    }

    @Test
    void clocksRunOutOnTickAndAreCheckedOnMove() {
        String s = play(start(), 1_000, "e2e4");                                   // black to move from t0+1s with 600 s
        Instant almost = t0.plusMillis(1_000 + ChessEngine.BANK_MS - 1);
        assertThat(engine.tick(s, almost)).isSameAs(s);
        String flagged = engine.tick(s, almost.plusMillis(1));
        JsonNode v = view(flagged, 1);
        assertThat(v.get("result").get("winner").asText()).isEqualTo("w");
        assertThat(v.get("result").get("reason").asText()).isEqualTo("timeout");
        assertThat(v.get("clocks").get("b").asLong()).isZero();
        assertThat(engine.result(flagged).orElseThrow().ranking()).containsExactly(0, 1);
        // a move sent after the flag fell is not played: the state carries the timeout instead
        String late = engine.apply(s, 1, mv("e7", "e5"), almost.plusSeconds(5));
        assertThat(view(late, 1).get("result").get("reason").asText()).isEqualTo("timeout");
        assertThat(view(late, 1).get("ply").asInt()).isEqualTo(1);
        // flagging against a bare king is a draw
        ObjectNode st = Json.read(start());
        st.put("fen", "4k3/8/8/8/8/8/8/4K2R w - - 0 1");
        String drawn = engine.tick(Json.write(st), t0.plusMillis(ChessEngine.BANK_MS + 1));
        assertThat(view(drawn, 0).get("result").get("winner").isNull()).isTrue();
    }

    @Test
    void resignationAndDrawOffers() {
        String s = play(start(), 1_000, "e2e4");
        String resigned = engine.apply(s, 0, "{\"resign\":true}", t0);           // white may resign when it isn't their turn
        assertThat(view(resigned, 0).get("result").get("winner").asText()).isEqualTo("b");
        assertThat(view(resigned, 0).get("result").get("reason").asText()).isEqualTo("resignation");

        assertThatThrownBy(() -> engine.apply(s, 1, "{\"acceptDraw\":true}", t0)).hasMessageContaining("No draw offer");
        String offered = engine.apply(s, 0, "{\"offerDraw\":true}", t0);
        assertThat(view(offered, 1).get("drawOffer").asInt()).isZero();
        assertThat(engine.apply(offered, 0, "{\"offerDraw\":true}", t0)).isEqualTo(offered);                 // re-offer: no change
        assertThatThrownBy(() -> engine.apply(offered, 0, "{\"acceptDraw\":true}", t0)).hasMessageContaining("No draw offer");
        String declined = engine.apply(offered, 1, "{\"declineDraw\":true}", t0);
        assertThat(view(declined, 0).get("drawOffer").isNull()).isTrue();
        String movedPast = engine.apply(offered, 1, mv("e7", "e5"), t0.plusSeconds(2));
        assertThat(view(movedPast, 0).get("drawOffer").isNull()).isTrue();                                 // a move declines
        String agreed = engine.apply(offered, 1, "{\"acceptDraw\":true}", t0);
        assertThat(view(agreed, 0).get("result").get("reason").asText()).isEqualTo("agreement");
        assertThat(engine.result(agreed).orElseThrow().ranks().values()).containsOnly(1);
        String mutual = engine.apply(offered, 1, "{\"offerDraw\":true}", t0);                                // both offered = agreed
        assertThat(view(mutual, 0).get("result").get("reason").asText()).isEqualTo("agreement");
    }

    @Test
    void leavingForfeitsAndMovesAreCappedInTheView() {
        String s = start();
        String left = engine.leave(s, 1, t0);
        assertThat(view(left, 0).get("result").get("winner").asText()).isEqualTo("w");
        assertThat(view(left, 0).get("result").get("reason").asText()).isEqualTo("abandoned");
        assertThat(engine.leave(left, 1, t0)).isEqualTo(left);
        assertThat(engine.canAct(left, 0)).isFalse();
        // only the last 200 SAN strings are kept in the view; ply keeps counting
        ObjectNode many = Json.read(s);
        many.put("fen", "k7/8/8/8/8/8/8/R6K w - - 0 1");
        for (int i = 0; i < ChessEngine.MOVES_KEPT + 10; i++) many.withArray("moves").add("Kb1");
        many.put("ply", ChessEngine.MOVES_KEPT + 10);
        String capped = engine.apply(Json.write(many), 0, mv("a1", "b1"), t0);
        assertThat(view(capped, 0).get("moves")).hasSize(ChessEngine.MOVES_KEPT);
        assertThat(view(capped, 0).get("moves").get(ChessEngine.MOVES_KEPT - 1).asText()).isEqualTo("Rb1");
        assertThat(view(capped, 0).get("ply").asInt()).isEqualTo(ChessEngine.MOVES_KEPT + 11);
    }
}
