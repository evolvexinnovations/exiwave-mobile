-- "First originator" of forwarded messages (3 Dec 2026). Messages stay end-to-end encrypted: the server never sees
-- content. When a message is forwarded, the app reports who it came from (whom the server already relayed it from)
-- and gets back an opaque origin id, which travels inside the encrypted message so later forwards point to the same
-- origin. Recipients only ever see "Forwarded" / "Forwarded many times"; super admins can look an origin up (audited).
create table forward_origin (
    id                 uuid primary key,
    origin_user_id     uuid        not null references app_user (id),
    source_message_id  varchar(64) not null,
    created_at         timestamptz not null default now(),
    unique (origin_user_id, source_message_id)
);
create table forward_event (
    id                 uuid primary key,
    origin_id          uuid        not null references forward_origin (id) on delete cascade,
    forwarder_user_id  uuid        not null references app_user (id),
    client_message_id  varchar(64) not null,
    to_user_id         uuid,
    to_group_id        uuid,
    hops               integer     not null,
    created_at         timestamptz not null default now()
);
create index forward_event_origin_idx on forward_event (origin_id, created_at);
create index forward_event_forwarder_idx on forward_event (forwarder_user_id, created_at desc);
