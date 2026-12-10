-- ExiWave official account: lets App Admin post a feature announcement that reaches EVERY user, both
-- as a Channel post (Channels are already not end-to-end, built for exactly this broadcast case - see
-- V32__channels_usernames_call_links.sql) and as a Status update visible to everyone (StatusVisibility
-- and StatusService.feed() special-case audience = 'EVERYONE' for this one reserved account; ordinary
-- users can never set that audience themselves - see StatusService.CreateStatus's @Pattern).
INSERT INTO app_user (id, phone_hash, phone_region, display_name, about, state, created_at, updated_at, version)
VALUES ('00000000-0000-0000-0000-00000000ff1c', 'exiwave:official-account', NULL, 'ExiWave',
        'Official updates and new features from ExiWave', 'ACTIVE', now(), now(), 0)
ON CONFLICT (id) DO NOTHING;

INSERT INTO channel (id, name, description, owner_id, verified, created_at, updated_at)
VALUES ('00000000-0000-0000-0000-00000000ff1d', 'ExiWave',
        'Official updates and new features from the ExiWave team.', '00000000-0000-0000-0000-00000000ff1c',
        true, now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO channel_admin (channel_id, user_id, role, added_at)
VALUES ('00000000-0000-0000-0000-00000000ff1d', '00000000-0000-0000-0000-00000000ff1c', 'OWNER', now())
ON CONFLICT (channel_id, user_id) DO NOTHING;

-- Every user who already exists follows the official channel from day one. New signups are
-- auto-followed at account-creation time instead (see OfficialChannelAutoFollow).
INSERT INTO channel_follow (channel_id, user_id, muted, followed_at)
SELECT '00000000-0000-0000-0000-00000000ff1d', id, false, now()
FROM app_user
WHERE id <> '00000000-0000-0000-0000-00000000ff1c' AND state <> 'DELETED'
ON CONFLICT (channel_id, user_id) DO NOTHING;
