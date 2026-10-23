package com.exiwave.games.engine;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.GameType;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

/**
 * Tic-tac-toe, best-of-N rounds. The challenger is X and starts round 1; the starter alternates each
 * round. A finished round stays on the board until the next round's starter plays (that move clears it).
 * Move payload: {"cell": 0..8}.
 */
@Component
public class TicTacToeEngine implements GameEngine {
    static final int[][] LINES = {{0, 1, 2}, {3, 4, 5}, {6, 7, 8}, {0, 3, 6}, {1, 4, 7}, {2, 5, 8}, {0, 4, 8}, {2, 4, 6}};

    @Override public GameType type() { return GameType.TICTACTOE; }

    @Override
    public String initialState(int bestOf, int level, long seed) {
        ObjectNode s = Json.MAPPER.createObjectNode();
        s.put("bestOf", bestOf);
        s.put("round", 1);
        s.set("board", emptyBoard());
        s.put("turn", "X");
        s.put("roundOver", false);
        s.putNull("roundWinner");
        s.putNull("line");
        ObjectNode wins = s.putObject("wins");
        wins.put("challenger", 0); wins.put("opponent", 0); wins.put("draws", 0);
        s.put("finished", false);
        s.putNull("winner");
        return Json.write(s);
    }

    private static ArrayNode emptyBoard() {
        ArrayNode b = Json.MAPPER.createArrayNode();
        for (int i = 0; i < 9; i++) b.addNull();
        return b;
    }

    static String mark(Side s) { return s == Side.CHALLENGER ? "X" : "O"; }
    static Side side(String mark) { return "X".equals(mark) ? Side.CHALLENGER : Side.OPPONENT; }
    /** Round r starts with X when r is odd, O when even. */
    static String starter(int round) { return round % 2 == 1 ? "X" : "O"; }

    @Override
    public boolean canAct(String stateJson, Side side) {
        ObjectNode s = Json.read(stateJson);
        if (s.path("finished").asBoolean()) return false;
        String turn = s.path("roundOver").asBoolean() ? starter(s.path("round").asInt() + 1) : s.path("turn").asText();
        return turn.equals(mark(side));
    }

    @Override
    public Outcome apply(String stateJson, Side by, String payloadJson) {
        ObjectNode s = Json.read(stateJson);
        if (s.path("finished").asBoolean()) throw ApiException.invalidState("The match is over.");
        int cell = Json.requireInt(Json.read(payloadJson), "cell", 0, 8);
        if (s.path("roundOver").asBoolean()) {
            int next = s.path("round").asInt() + 1;
            s.put("round", next);
            s.set("board", emptyBoard());
            s.put("turn", starter(next));
            s.put("roundOver", false);
            s.putNull("roundWinner");
            s.putNull("line");
        }
        if (!s.path("turn").asText().equals(mark(by))) throw ApiException.invalidState("Not your turn.");
        ArrayNode board = (ArrayNode) s.get("board");
        if (!board.get(cell).isNull()) throw ApiException.badRequest("That square is taken.");
        board.set(cell, Json.MAPPER.getNodeFactory().textNode(mark(by)));

        int[] line = winningLine(board);
        ObjectNode wins = (ObjectNode) s.get("wins");
        if (line != null) {
            s.put("roundOver", true);
            s.put("roundWinner", mark(by));
            ArrayNode ln = s.putArray("line");
            for (int i : line) ln.add(i);
            wins.put(by.key(), wins.path(by.key()).asInt() + 1);
        } else if (isFull(board)) {
            s.put("roundOver", true);
            s.put("roundWinner", "draw");
            wins.put("draws", wins.path("draws").asInt() + 1);
        } else {
            s.put("turn", mark(by.opposite()));
        }
        return finish(s);
    }

    private Outcome finish(ObjectNode s) {
        ObjectNode wins = (ObjectNode) s.get("wins");
        int c = wins.path("challenger").asInt(), o = wins.path("opponent").asInt();
        int bestOf = s.path("bestOf").asInt(1);
        int needed = bestOf / 2 + 1;
        boolean roundsExhausted = s.path("roundOver").asBoolean() && s.path("round").asInt() >= bestOf;
        Side winner = null;
        boolean finished = false;
        if (c >= needed || o >= needed || roundsExhausted) {
            finished = true;
            winner = c > o ? Side.CHALLENGER : o > c ? Side.OPPONENT : null;
            s.put("finished", true);
            if (winner == null) s.put("winner", "draw"); else s.put("winner", winner.key());
        }
        return new Outcome(Json.write(s), finished, winner, c, o);
    }

    @Override
    public Object view(String stateJson, Side viewer) { return Json.read(stateJson); }

    /** Pure helpers, also used by tests. Board entries are "X", "O" or null. */
    public static int[] winningLine(JsonNode board) {
        for (int[] l : LINES) {
            JsonNode a = board.get(l[0]);
            if (a.isNull()) continue;
            if (a.asText().equals(board.get(l[1]).asText()) && a.asText().equals(board.get(l[2]).asText())) return l;
        }
        return null;
    }

    public static boolean isFull(JsonNode board) {
        for (JsonNode c : board) if (c.isNull()) return false;
        return true;
    }
}
