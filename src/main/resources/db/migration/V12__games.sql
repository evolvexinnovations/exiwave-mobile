-- Games with competition: head-to-head challenges (tic-tac-toe, rock-paper-scissors, quiz) between
-- two users, plus a per-game rating (ELO, K=32) with win streaks and a level derived from wins.

CREATE TABLE game_challenge (
    id                       UUID PRIMARY KEY,
    game                     VARCHAR(16) NOT NULL,                     -- TICTACTOE | RPS | QUIZ
    challenger_id            UUID        NOT NULL REFERENCES app_user (id),
    opponent_id              UUID        NOT NULL REFERENCES app_user (id),
    state                    VARCHAR(16) NOT NULL,                     -- PENDING | ACCEPTED | DECLINED | EXPIRED | FINISHED
    best_of                  INT         NOT NULL DEFAULT 1,
    level                    INT         NOT NULL DEFAULT 1,
    created_at               TIMESTAMPTZ NOT NULL,
    expires_at               TIMESTAMPTZ NOT NULL,
    finished_at              TIMESTAMPTZ,
    winner_id                UUID,
    score_challenger         INT         NOT NULL DEFAULT 0,
    score_opponent           INT         NOT NULL DEFAULT 0,
    rating_delta_challenger  INT,
    rating_delta_opponent    INT,
    moves_json               TEXT,                                      -- live match state (engine-specific)
    version                  BIGINT      NOT NULL DEFAULT 0
);
CREATE INDEX idx_game_challenge_challenger ON game_challenge (challenger_id, state);
CREATE INDEX idx_game_challenge_opponent   ON game_challenge (opponent_id, state);
CREATE INDEX idx_game_challenge_pending    ON game_challenge (expires_at) WHERE state = 'PENDING';

CREATE TABLE game_rating (
    user_id     UUID        NOT NULL REFERENCES app_user (id),
    game        VARCHAR(16) NOT NULL,
    rating      INT         NOT NULL DEFAULT 1000,
    wins        INT         NOT NULL DEFAULT 0,
    losses      INT         NOT NULL DEFAULT 0,
    draws       INT         NOT NULL DEFAULT 0,
    streak      INT         NOT NULL DEFAULT 0,
    best_streak INT         NOT NULL DEFAULT 0,
    level       INT         NOT NULL DEFAULT 1,
    updated_at  TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, game)
);
CREATE INDEX idx_game_rating_game_rating ON game_rating (game, rating DESC);
