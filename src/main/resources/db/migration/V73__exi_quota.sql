-- Exi allowances per account: pictures (default 10 a day) and questions (default 20 a day).
-- See exiwave.assistant.images.* and exiwave.assistant.daily-question-limit.
-- Only counts are kept: no prompts, questions or images are stored.
create table exi_quota (
    user_id      uuid        not null,
    kind         varchar(16) not null,
    used         integer     not null default 0,
    period_start date        not null,
    updated_at   timestamptz not null default now(),
    primary key (user_id, kind)
);
