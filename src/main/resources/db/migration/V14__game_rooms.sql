-- Multiplayer game rooms (Ludo 2-4 players, Blitz 2-6 players). The server owns the rules: the
-- engine state lives in game_room.state_json and never leaves the server unmasked. Ratings reuse
-- game_rating (multiplayer ELO against the average of the other players).

CREATE TABLE game_room (
    id           UUID PRIMARY KEY,
    game         VARCHAR(16) NOT NULL,                       -- LUDO | BLITZ
    mode         VARCHAR(16) NOT NULL DEFAULT 'CLASSIC',     -- CLASSIC | QUICK | TEAM
    visibility   VARCHAR(16) NOT NULL DEFAULT 'PRIVATE',     -- PRIVATE | PUBLIC
    host_id      UUID        NOT NULL REFERENCES app_user (id),
    max_players  INT         NOT NULL,
    min_players  INT         NOT NULL,
    state        VARCHAR(16) NOT NULL,                       -- LOBBY | PLAYING | FINISHED | ABANDONED
    state_json   TEXT,                                       -- engine state (server-only)
    rematch_of   UUID,
    created_at   TIMESTAMPTZ NOT NULL,
    started_at   TIMESTAMPTZ,
    finished_at  TIMESTAMPTZ,
    expires_at   TIMESTAMPTZ,                                -- lobby idle deadline
    version      BIGINT      NOT NULL DEFAULT 0
);
CREATE INDEX idx_game_room_host    ON game_room (host_id, state);
CREATE INDEX idx_game_room_state   ON game_room (state);
CREATE INDEX idx_game_room_expires ON game_room (expires_at) WHERE state = 'LOBBY';
CREATE INDEX idx_game_room_rematch ON game_room (rematch_of) WHERE rematch_of IS NOT NULL;

CREATE TABLE game_room_player (
    room_id      UUID        NOT NULL REFERENCES game_room (id) ON DELETE CASCADE,
    user_id      UUID        NOT NULL REFERENCES app_user (id),
    seat         INT         NOT NULL,
    team         INT,
    ready        BOOLEAN     NOT NULL DEFAULT FALSE,
    connected    BOOLEAN     NOT NULL DEFAULT TRUE,
    result_rank  INT,
    score        INT,
    rating_delta INT,
    last_nonce   VARCHAR(64),                                -- idempotency for POST /action retries
    joined_at    TIMESTAMPTZ NOT NULL,
    left_at      TIMESTAMPTZ,
    PRIMARY KEY (room_id, user_id)
);
CREATE INDEX idx_game_room_player_user ON game_room_player (user_id, joined_at DESC);

CREATE TABLE game_room_invite (
    room_id    UUID        NOT NULL REFERENCES game_room (id) ON DELETE CASCADE,
    user_id    UUID        NOT NULL REFERENCES app_user (id),
    state      VARCHAR(16) NOT NULL,                         -- PENDING | ACCEPTED | DECLINED | EXPIRED
    created_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (room_id, user_id)
);
CREATE INDEX idx_game_room_invite_user ON game_room_invite (user_id, state);
