-- Computer players for the games rooms. Three fixed accounts so game_room_player's FK on app_user
-- holds; their phone_hash can never equal an HMAC digest, so no sign-in or discovery ever matches them,
-- and the application (BotUsers / UserService.existsActive) treats them as unreachable for messaging,
-- calls, contacts, challenges and leaderboards.
INSERT INTO app_user (id, phone_hash, display_name, about, state, created_at, updated_at)
VALUES ('00000000-0000-4000-8000-00000000b071', 'bot:1', 'Exi Bot Nova',  'Computer player', 'ACTIVE', now(), now()),
       ('00000000-0000-4000-8000-00000000b072', 'bot:2', 'Exi Bot Pixel', 'Computer player', 'ACTIVE', now(), now()),
       ('00000000-0000-4000-8000-00000000b073', 'bot:3', 'Exi Bot Zed',   'Computer player', 'ACTIVE', now(), now())
ON CONFLICT (id) DO NOTHING;

-- A seat taken by a computer player; such rooms are casual (no rating change).
ALTER TABLE game_room_player ADD COLUMN bot BOOLEAN NOT NULL DEFAULT FALSE;
-- Bot strength for the room: EASY | NORMAL | HARD; null for human-only rooms.
ALTER TABLE game_room ADD COLUMN difficulty VARCHAR(8);
-- Fill every empty seat with a bot when the host starts the match.
ALTER TABLE game_room ADD COLUMN fill_with_bots BOOLEAN NOT NULL DEFAULT FALSE;
