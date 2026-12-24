-- 24 Dec (tester rows 35–38): My Stickers — favourite GIFs / stickers and stickers a user made, shared by the phone
-- and every linked browser. Only the owner can read them. Picture stickers are small (512 KB at most).
CREATE TABLE user_sticker (
    id            uuid PRIMARY KEY,
    user_id       uuid         NOT NULL,
    sticker_key   varchar(96)  NOT NULL,
    kind          varchar(10)  NOT NULL,
    emoji         varchar(64),
    gif_json      text,
    mime          varchar(40),
    width         integer,
    height        integer,
    data          bytea,
    size_bytes    integer      NOT NULL DEFAULT 0,
    favourite     boolean      NOT NULL DEFAULT false,
    created_by_me boolean      NOT NULL DEFAULT false,
    created_at    timestamptz  NOT NULL,
    updated_at    timestamptz  NOT NULL,
    CONSTRAINT uq_user_sticker UNIQUE (user_id, sticker_key)
);
CREATE INDEX ix_user_sticker_user ON user_sticker (user_id, updated_at DESC);
