-- Address the person enters themselves (3 Dec 2026). Never shown to other users; super admins can see it (audited).
create table user_private_details (
    user_id      uuid primary key references app_user (id),
    address_line varchar(200),
    city         varchar(80),
    state        varchar(80),
    postal_code  varchar(16),
    country      varchar(64),
    updated_at   timestamptz not null default now()
);
