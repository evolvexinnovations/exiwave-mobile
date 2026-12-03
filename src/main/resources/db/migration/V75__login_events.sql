-- Sign-in history (3 Dec 2026): one row per successful sign-in. IP is the client address seen by the load balancer;
-- city/region/country come from CloudFront viewer headers when present. GPS is added by the app afterwards, only if
-- the person allowed location for this sign-in. Visible to the person (Settings) and to super admins (audited).
create table login_event (
    id           uuid primary key,
    user_id      uuid        not null references app_user (id),
    device_id    uuid,
    session_id   uuid,
    method       varchar(16) not null,
    ip           varchar(64),
    city         varchar(80),
    region       varchar(80),
    country      varchar(8),
    user_agent   varchar(200),
    latitude     double precision,
    longitude    double precision,
    accuracy_m   double precision,
    located_at   timestamptz,
    created_at   timestamptz not null default now()
);
create index login_event_user_idx on login_event (user_id, created_at desc);
create index login_event_device_idx on login_event (device_id, created_at desc);
