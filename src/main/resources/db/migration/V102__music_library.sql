-- 15 Dec (tester TC8): the in-app song library for music / voice statuses. Royalty-free tracks the super admin
-- uploads in the console (audio + optional cover in the public app bucket under official/music/). Each track keeps
-- its licence and the attribution its licence asks for.
create table music_track (
    id           uuid primary key,
    title        varchar(120) not null,
    artist       varchar(120) not null,
    category     varchar(40)  not null,
    duration_ms  integer      not null check (duration_ms > 0),
    audio_key    varchar(300) not null,
    cover_key    varchar(300),
    licence      varchar(200) not null,
    attribution  varchar(300),
    active       boolean      not null default true,
    uses         bigint       not null default 0,
    created_by   uuid,
    created_at   timestamptz  not null default now()
);
create index music_track_active_category on music_track (active, category, created_at desc);
