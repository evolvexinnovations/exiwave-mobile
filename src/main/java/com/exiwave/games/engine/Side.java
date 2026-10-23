package com.exiwave.games.engine;

/** Which seat a player occupies in a challenge. Serialised in state JSON as lower-case ("challenger"/"opponent"). */
public enum Side {
    CHALLENGER, OPPONENT;

    public Side opposite() { return this == CHALLENGER ? OPPONENT : CHALLENGER; }
    public String key() { return name().toLowerCase(); }
    public static Side fromKey(String k) { return k == null ? null : valueOf(k.toUpperCase()); }
}
