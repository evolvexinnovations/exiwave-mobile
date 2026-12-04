-- EXI Security Intelligence Platform (EXI-SIP), 4 Dec 2026.
-- Rules for every table here:
--  * No second copy of a person's name, phone number, e-mail or location: rows point at app_user / device /
--    login_event by id, and hold scores, signals and decisions only.
--  * No message content: ExiWave is end-to-end encrypted. Forwarded messages are known only by a keyed
--    fingerprint the sender's phone computes (exi_message_fingerprint); report evidence is stored only when the
--    reporter chose to share it (abuse_report.evidence_*), encrypted with the server's SecretCipher.
--  * product = EXIWAVE | EXIMAIL | EXICONNECT, so one platform serves every Evolve X product.
--  * Retention: exi_data_retention_policy drives a nightly purge (SipRetentionJob).

-- ── Trust ID ───────────────────────────────────────────────────────────────────────────────────────────────
create table exi_trust_identity (
    user_id          uuid primary key references app_user (id) on delete cascade,
    trust_id         varchar(24)  not null unique,        -- EXI-IND-7K4Q-29XM + check character
    country          varchar(2),                          -- from the verified phone number's region
    classification   varchar(16)  not null default 'UNVERIFIED', -- VERIFIED|TRUSTED|UNVERIFIED|UNDER_REVIEW|SUSPICIOUS|RESTRICTED
    reasons          varchar(1000) not null default '',   -- reason codes, '|' separated (explainable)
    manual           boolean      not null default false, -- set by a reviewer: automatic rules don't override it
    security_status  varchar(16)  not null default 'OK',  -- OK|AT_RISK|LOCKED
    reviewed_by      uuid,
    reviewed_at      timestamptz,
    created_at       timestamptz  not null,
    updated_at       timestamptz  not null
);
create index exi_trust_class_idx on exi_trust_identity (classification);
create index exi_trust_country_idx on exi_trust_identity (country);

create table exi_identity_verification (
    id            uuid primary key,
    user_id       uuid        not null references app_user (id) on delete cascade,
    method        varchar(16) not null,                   -- PHONE_OTP|PHONE_FIREBASE|EMAIL|PASSKEY|KYC
    status        varchar(12) not null,                   -- VERIFIED|FAILED|REVOKED
    provider      varchar(40),
    evidence_ref  varchar(120),                           -- a provider reference, never an ID number
    verified_at   timestamptz,
    created_at    timestamptz not null,
    unique (user_id, method)
);

create table exi_device_trust (
    device_id    uuid primary key references device (id) on delete cascade,
    user_id      uuid        not null references app_user (id) on delete cascade,
    score        integer     not null,                    -- 0..100 (higher = more trusted)
    level        varchar(12) not null,                    -- TRUSTED|NORMAL|NEW|RISKY
    reasons      varchar(500) not null default '',
    updated_at   timestamptz not null
);
create index exi_device_trust_user_idx on exi_device_trust (user_id);

-- ── Forwarding intelligence ──────────────────────────────────────────────────────────────────────────────
create table exi_message_fingerprint (
    id                  uuid primary key,
    product             varchar(12) not null,
    epoch               varchar(7)  not null,             -- YYYY-MM: the fingerprint key rotates monthly
    fp                  varchar(64) not null,             -- keyed hash computed on the sender's device
    first_seen_at       timestamptz not null,
    last_seen_at        timestamptz not null,
    forward_count       integer     not null default 0,
    distinct_forwarders integer     not null default 0,
    report_count        integer     not null default 0,
    url_flagged         boolean     not null default false,
    risk_level          varchar(8)  not null default 'LOW',
    reasons             varchar(500) not null default '',
    unique (product, epoch, fp)
);
create index exi_fp_risk_idx on exi_message_fingerprint (risk_level, last_seen_at desc);

create table exi_fingerprint_forwarder (
    fingerprint_id uuid not null references exi_message_fingerprint (id) on delete cascade,
    user_id        uuid not null references app_user (id) on delete cascade,
    first_at       timestamptz not null,
    primary key (fingerprint_id, user_id)
);

alter table forward_event add column fingerprint_id uuid references exi_message_fingerprint (id) on delete set null;
alter table forward_event add column product varchar(12) not null default 'EXIWAVE';
create index forward_event_fp_idx on forward_event (fingerprint_id);

create table exi_sender_reputation (
    user_id        uuid primary key references app_user (id) on delete cascade,
    score          integer     not null default 50,      -- 0..100
    reports_30d    integer     not null default 0,
    forwards_24h   integer     not null default 0,
    detections_30d integer     not null default 0,
    reasons        varchar(500) not null default '',
    updated_at     timestamptz not null
);

-- ── URL reputation (hash-prefix lists: full URLs never leave the phone unless they match a prefix) ────────
create table exi_url_reputation (
    id          uuid primary key,
    kind        varchar(8)  not null,                     -- URL|HOST
    hash        varchar(64) not null,                     -- sha256 hex of the normalised URL or host
    prefix      varchar(8)  not null,                     -- first 8 hex characters of hash
    verdict     varchar(12) not null,                     -- MALICIOUS|SUSPICIOUS|SAFE
    category    varchar(24) not null default 'PHISHING',  -- PHISHING|MALWARE|SCAM|SPAM|OTHER
    source      varchar(24) not null default 'ADMIN',     -- ADMIN|REPORTS|FEED
    note        varchar(300) not null default '',
    created_by  uuid,
    created_at  timestamptz not null,
    expires_at  timestamptz,
    unique (kind, hash)
);
create index exi_url_prefix_idx on exi_url_reputation (prefix);

-- ── Detections, incidents, alerts ────────────────────────────────────────────────────────────────────────
create table exi_detection_event (
    id           uuid primary key,
    product      varchar(12) not null,
    kind         varchar(24) not null,                    -- SPAM|SCAM|PHISHING|IMPERSONATION|BULK_FORWARDING|ACCOUNT_TAKEOVER|LOGIN_ANOMALY|SUSPICIOUS_URL|FRAUD
    user_id      uuid references app_user (id) on delete cascade,
    subject_type varchar(24),
    subject_id   varchar(64),
    risk_level   varchar(8)  not null,                    -- LOW|MEDIUM|HIGH|CRITICAL
    rule_codes   varchar(300) not null,
    explanation  varchar(1000) not null,
    mode         varchar(8)  not null,                    -- OBSERVE|ENFORCE (what the policy was when it fired)
    country      varchar(2),
    incident_id  uuid,
    created_at   timestamptz not null
);
create index exi_det_time_idx on exi_detection_event (created_at desc);
create index exi_det_user_idx on exi_detection_event (user_id, created_at desc);
create index exi_det_kind_idx on exi_detection_event (kind, risk_level, created_at desc);
-- One detection per subject (a sign-in, a sender-hour…), so jobs running on several servers never double-count.
create unique index exi_det_subject_idx on exi_detection_event (kind, subject_type, subject_id) where subject_id is not null;

create table exi_security_incident (
    id           uuid primary key,
    product      varchar(12) not null,
    kind         varchar(24) not null,
    severity     varchar(8)  not null,
    state        varchar(14) not null default 'OPEN',     -- OPEN|INVESTIGATING|RESOLVED|DISMISSED
    user_id      uuid references app_user (id) on delete set null,
    title        varchar(200) not null,
    summary      varchar(2000) not null default '',
    assignee_id  uuid,
    resolution   varchar(1000),
    created_at   timestamptz not null,
    updated_at   timestamptz not null,
    resolved_at  timestamptz,
    version      bigint not null default 0
);
create index exi_inc_state_idx on exi_security_incident (state, severity, created_at desc);
create index exi_inc_user_idx on exi_security_incident (user_id);
alter table exi_detection_event add constraint exi_det_incident_fk foreign key (incident_id) references exi_security_incident (id) on delete set null;

create table exi_security_alert (
    id          uuid primary key,
    user_id     uuid        not null references app_user (id) on delete cascade,
    incident_id uuid references exi_security_incident (id) on delete set null,
    level       varchar(8)  not null,
    code        varchar(40) not null,
    message     varchar(500) not null,
    created_at  timestamptz not null,
    seen_at     timestamptz
);
create index exi_alert_user_idx on exi_security_alert (user_id, created_at desc);

-- ── Reports: evidence only when the reporter chose to share it ───────────────────────────────────────────
alter table abuse_report add column product varchar(12) not null default 'EXIWAVE';
alter table abuse_report add column evidence_cipher text;          -- SecretCipher(text the reporter shared)
alter table abuse_report add column evidence_consent boolean not null default false;
alter table abuse_report add column fingerprint_id uuid references exi_message_fingerprint (id) on delete set null;
alter table abuse_report add column reviewed_by uuid;
alter table abuse_report add column reviewed_at timestamptz;
alter table abuse_report add column decision varchar(300);
create index abuse_report_state_idx on abuse_report (state, created_at);

-- ── Policies, consent, retention ─────────────────────────────────────────────────────────────────────────
create table exi_security_policy (
    id          uuid primary key,
    product     varchar(12),                              -- null = global default
    key         varchar(64)  not null,
    enabled     boolean      not null default true,
    value       varchar(2000) not null default '{}',     -- JSON settings for the feature
    version     integer      not null default 1,
    updated_by  uuid,
    updated_at  timestamptz  not null
);
create unique index exi_policy_key_idx on exi_security_policy (coalesce(product, '*'), key);

create table exi_user_consent (
    id         uuid primary key,
    user_id    uuid        not null references app_user (id) on delete cascade,
    purpose    varchar(32) not null,                      -- REPORT_CONTENT_REVIEW|SECURITY_ALERTS
    version    integer     not null,
    granted    boolean     not null,
    created_at timestamptz not null
);
create index exi_consent_user_idx on exi_user_consent (user_id, purpose, created_at desc);

create table exi_data_retention_policy (
    table_key   varchar(40) primary key,
    days        integer     not null,
    updated_by  uuid,
    updated_at  timestamptz not null
);
insert into exi_data_retention_policy (table_key, days, updated_at) values
    ('detection_events', 90, now()),
    ('security_alerts', 90, now()),
    ('fingerprints', 90, now()),
    ('incidents', 365, now()),
    ('forward_events', 365, now()),
    ('login_events', 365, now());

-- The spam job counts recent direct-message envelopes (metadata only). Envelopes are short-lived, so this index is small.
create index if not exists message_envelope_created_idx on message_envelope (created_at);
