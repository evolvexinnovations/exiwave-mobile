package com.exiwave.games;

public enum ChallengeState {
    PENDING, ACCEPTED, DECLINED, EXPIRED, FINISHED;

    public boolean isOpen() { return this == PENDING || this == ACCEPTED; }
}
