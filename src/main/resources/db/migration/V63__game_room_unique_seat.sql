-- Ludo colour pick (tester round 23 Nov): a colour is a seat, and two players still at the table can never hold the
-- same seat of a room. The service refuses a taken colour; this index backs it up under concurrent picks.
-- Wrapped so a database that already holds an (impossible in practice) duplicate keeps booting without the index.
DO $$
BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS ux_game_room_player_active_seat ON game_room_player (room_id, seat) WHERE left_at IS NULL;
EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'game_room_player has duplicate active seats; unique seat index not created';
END $$;
