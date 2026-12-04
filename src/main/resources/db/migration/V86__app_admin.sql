-- (V86: V85 is phone visibility from the other work stream on 4 Dec.)
-- Admin Console → ExiWave App (4 Dec 2026): feature switches, game bans, channel take-downs, daily usage numbers.
-- Nothing here holds message content: chats stay end-to-end encrypted.

create table app_feature_switch (
    key         varchar(40)  primary key,          -- GAMES, GAME_LUDO, CHANNEL_CREATE, STATUS_POST, CALLS, GROUP_CREATE…
    enabled     boolean      not null,
    message     varchar(300) not null default '',  -- shown to people when it's off
    updated_by  uuid,
    updated_at  timestamptz  not null
);

create table game_ban (
    user_id     uuid primary key references app_user (id) on delete cascade,
    until       timestamptz,                       -- null = until lifted
    reason      varchar(300) not null,
    created_by  uuid         not null,
    created_at  timestamptz  not null
);

-- One number per day and key (Asia/Kolkata days). Kept even after the rows it was counted from are cleaned up.
create table app_daily_stat (
    day    date        not null,
    key    varchar(40) not null,
    value  bigint      not null,
    primary key (day, key)
);

-- A channel ExiWave took down: hidden from everyone, and its owner can't reopen it.
alter table channel add column taken_down_at timestamptz;
alter table channel add column taken_down_reason varchar(300);
