-- What a phone reports about itself at sign-in / app start (2 Dec 2026). Android 10+ blocks apps from reading the
-- IMEI, so the per-app Android ID (iOS: identifierForVendor) is stored instead, with model and OS version.
alter table device add column hardware_id  varchar(64);
alter table device add column model        varchar(64);
alter table device add column manufacturer varchar(64);
alter table device add column os_version   varchar(32);
alter table device add column identity_at  timestamptz;
create index device_hardware_id_idx on device (hardware_id) where hardware_id is not null;
