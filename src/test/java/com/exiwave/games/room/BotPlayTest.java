package com.exiwave.games.room;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.common.security.BotUsers;
import com.exiwave.games.GameRating;
import com.exiwave.games.GameRepositories;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.dto.RoomDtos.*;
import com.exiwave.games.room.engine.BlitzEngine;
import com.exiwave.games.room.engine.BotDifficulty;
import com.exiwave.games.room.engine.BotPlayer;
import com.exiwave.games.room.engine.LudoEngine;
import com.exiwave.games.room.engine.RoomEngine.Seat;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.Platform;
import com.exiwave.identity.UserService;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** Computer players driven through {@link RoomService#tick}: whole matches, decision quality per difficulty, timing. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class BotPlayTest {
    @Mock RoomRepositories.Rooms rooms;
    @Mock RoomRepositories.Players players;
    @Mock RoomRepositories.Invites invites;
    @Mock GameRepositories.Ratings ratings;
    @Mock GameRepositories.Challenges challenges;
    @Mock UserService users;
    @Mock DeviceRepository devices;
    @Mock CommunicationAuthorizationService authz;
    @Mock RateLimiter rateLimiter;
    @Mock ApplicationEventPublisher events;
    @Mock StringRedisTemplate redis;

    private static final long SEED = 20261026L;
    private final Instant t0 = Instant.parse("2026-10-26T09:00:00Z");
    private final UUID alice = UUID.randomUUID();
    private final AuthenticatedUser aliceAuth = new AuthenticatedUser(alice, UUID.randomUUID(), UUID.randomUUID());
    private final Map<UUID, GameRoom> roomStore = new LinkedHashMap<>();
    private final Map<RoomUserId, GameRoomPlayer> playerStore = new LinkedHashMap<>();
    private final Map<GameRating.Key, GameRating> ratingStore = new HashMap<>();
    private final LudoEngine ludo = new LudoEngine();
    private final BotPlayer bots = new BotPlayer(ludo);
    private RoomService service;

    @BeforeEach
    void setUp() {
        service = new RoomService(rooms, players, invites, ratings, challenges, List.of(ludo, new BlitzEngine()), bots, users, devices, authz, rateLimiter, events, redis,
                Clock.fixed(t0, ZoneOffset.UTC));
        service.seedSource(() -> SEED);
        when(rooms.save(any())).thenAnswer(inv -> { GameRoom r = inv.getArgument(0); roomStore.put(r.getId(), r); return r; });
        when(rooms.findById(any())).thenAnswer(inv -> Optional.ofNullable(roomStore.get(inv.<UUID>getArgument(0))));
        when(rooms.countByHostIdAndStateIn(any(), any())).thenReturn(0L);
        when(players.save(any())).thenAnswer(inv -> { GameRoomPlayer p = inv.getArgument(0); playerStore.put(p.getId(), p); return p; });
        when(players.findByIdRoomIdOrderBySeatAsc(any())).thenAnswer(inv -> playerStore.values().stream()
                .filter(p -> p.getRoomId().equals(inv.getArgument(0))).sorted(Comparator.comparingInt(GameRoomPlayer::getSeat)).toList());
        when(players.findByIdRoomIdIn(any())).thenAnswer(inv -> { Collection<UUID> ids = inv.getArgument(0); return playerStore.values().stream().filter(p -> ids.contains(p.getRoomId())).toList(); });
        when(invites.findByIdRoomId(any())).thenReturn(List.of());
        when(ratings.save(any())).thenAnswer(inv -> { GameRating r = inv.getArgument(0); ratingStore.put(new GameRating.Key(r.getUserId(), r.getGame()), r); return r; });
        when(ratings.findById(any())).thenAnswer(inv -> Optional.ofNullable(ratingStore.get(inv.<GameRating.Key>getArgument(0))));
        when(users.existsActive(any())).thenAnswer(inv -> !BotUsers.isBot(inv.getArgument(0)));
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(any())).thenAnswer(inv ->
                List.of(new Device(inv.getArgument(0), "phone", Platform.ANDROID, "1.0", t0)));
    }

    private ObjectNode state(UUID roomId) { return Json.read(roomStore.get(roomId).getStateJson()); }

    // ------------------------------------------------------------------ Ludo

    @Test
    void ludoBotPlaysASoloMatchToTheEndWithoutEverTimingOut() {
        RoomView v = service.solo(aliceAuth, new SoloRequest("LUDO", "QUICK", 1, "NORMAL"));
        assertThat(v.state()).isEqualTo("PLAYING");
        assertThat(v.casual()).isTrue();
        int botSeat = v.players().stream().filter(RoomPlayerView::bot).findFirst().orElseThrow().seat();
        Instant now = t0;
        int ticks = 0, botActions = 0;
        Set<String> seenLog = new HashSet<>();
        boolean botTimedOut = false;
        while (roomStore.get(v.id()).getState() == RoomState.PLAYING && ticks < 6_000) {
            ObjectNode s = state(v.id());
            // the human (alice) never plays: skip straight to her turn timeout so the engine auto-moves for her
            now = s.path("turnSeat").asInt() == botSeat ? now.plusSeconds(1) : Instant.ofEpochMilli(s.path("turnEndsAt").asLong());
            int rollsBefore = s.path("rolls").asInt();
            service.tick(v.id(), now);
            ticks++;
            ObjectNode after = state(v.id());
            if (s.path("turnSeat").asInt() == botSeat && after.path("rolls").asInt() > rollsBefore) botActions++;
            for (JsonNode e : after.withArray("log")) {
                String key = e.toString() + "@" + after.path("rolls").asInt();
                if (seenLog.add(key) && e.path("t").asText().equals("timeout") && e.path("seat").asInt() == botSeat) botTimedOut = true;
            }
        }
        GameRoom room = roomStore.get(v.id());
        assertThat(room.getState()).as("finished within %s ticks", ticks).isEqualTo(RoomState.FINISHED);
        assertThat(botActions).isGreaterThan(5);
        assertThat(botTimedOut).as("a bot never times out").isFalse();
        RoomView done = service.get(aliceAuth, v.id());
        assertThat(done.result()).isNotNull();
        assertThat(done.result().ranking()).containsExactlyInAnyOrder(alice, BotUsers.ALL.get(0).id());
        assertThat(done.result().ratingDeltas().values()).containsOnly(0);
        assertThat(done.players()).allMatch(p -> p.resultRank() != null && p.score() != null);
        assertThat(ratingStore).isEmpty();
        assertThat(service.activeRooms()).doesNotContain(v.id());
        // the bot's frames went to the human only
        ArgumentCaptor<Object> cap = ArgumentCaptor.forClass(Object.class);
        verify(events, atLeastOnce()).publishEvent(cap.capture());
        assertThat(cap.getAllValues().stream().filter(DomainEvents.RealtimeFrame.class::isInstance).map(DomainEvents.RealtimeFrame.class::cast))
                .allMatch(f -> f.userId().equals(alice));
    }

    @Test
    void ludoBotActsOnlyAfterItsThinkingDelayAndWithinTheDifficultyRange() {
        RoomView v = service.solo(aliceAuth, new SoloRequest("LUDO", "CLASSIC", 1, "HARD"));
        // alice's first turn times out at t0+30s; the bot's turn then begins at that instant
        service.tick(v.id(), t0.plusSeconds(30));
        ObjectNode s = state(v.id());
        assertThat(s.path("turnSeat").asInt()).isEqualTo(1);
        Instant turnStart = Instant.ofEpochMilli(s.path("turnEndsAt").asLong()).minusSeconds(LudoEngine.TURN_SECONDS);
        BotPlayer.Move move = bots.plan(com.exiwave.games.GameType.LUDO, roomStore.get(v.id()).getStateJson(), 1, BotDifficulty.HARD).orElseThrow();
        long delay = move.dueAt().toEpochMilli() - turnStart.toEpochMilli();
        assertThat(delay).isBetween(500L, 900L);
        assertThat(move.payload()).isEqualTo("{\"roll\":true}");
        assertThat(bots.plan(com.exiwave.games.GameType.LUDO, roomStore.get(v.id()).getStateJson(), 1, BotDifficulty.HARD)).contains(move);   // deterministic
        int rolls = s.path("rolls").asInt();
        service.tick(v.id(), move.dueAt().minusMillis(1));
        assertThat(state(v.id()).path("rolls").asInt()).isEqualTo(rolls);                 // too early: still thinking
        service.tick(v.id(), move.dueAt());
        assertThat(state(v.id()).path("rolls").asInt()).isEqualTo(rolls + 1);             // due: rolled
        // nothing planned for a seat that can't act
        int turn = state(v.id()).path("turnSeat").asInt();
        assertThat(bots.plan(com.exiwave.games.GameType.LUDO, roomStore.get(v.id()).getStateJson(), 1 - turn, BotDifficulty.HARD)).isEmpty();
    }

    // ------------------------------------------------------------------ Blitz

    @Test
    void blitzBotsAnswerEveryRoundAndScoreByDifficulty() {
        Map<BotDifficulty, Integer> total = new EnumMap<>(BotDifficulty.class);
        Map<BotDifficulty, Double> avgMs = new EnumMap<>(BotDifficulty.class);
        for (BotDifficulty d : BotDifficulty.values()) {
            RoomView v = service.solo(aliceAuth, new SoloRequest("BLITZ", null, 3, d.name()));
            assertThat(v.players()).hasSize(4);
            assertThat(v.players().stream().filter(RoomPlayerView::bot).map(RoomPlayerView::displayName)).containsExactlyInAnyOrder("Exi Bot Nova", "Exi Bot Pixel", "Exi Bot Zed");
            Instant now = t0;
            int ticks = 0;
            while (roomStore.get(v.id()).getState() == RoomState.PLAYING && ticks++ < 1_000) {
                now = now.plusMillis(200);
                service.tick(v.id(), now);
            }
            assertThat(roomStore.get(v.id()).getState()).isEqualTo(RoomState.FINISHED);
            ObjectNode s = state(v.id());
            assertThat(s.withArray("roundResults")).hasSize(BlitzEngine.ROUNDS);
            int points = 0; long ms = 0; int answers = 0;
            for (JsonNode rr : s.withArray("roundResults")) {
                for (JsonNode r : rr.withArray("results")) {
                    if (r.path("seat").asInt() == 0) { assertThat(r.path("answered").asBoolean()).isFalse(); continue; }
                    assertThat(r.path("answered").asBoolean()).as("%s bot answered round %s", d, rr.path("round")).isTrue();
                    points += r.path("points").asInt(); ms += r.path("ms").asLong(); answers++;
                }
            }
            assertThat(answers).isEqualTo(3 * BlitzEngine.ROUNDS);
            total.put(d, points);
            avgMs.put(d, ms / (double) answers);
            RoomView done = service.get(aliceAuth, v.id());
            assertThat(done.result().ranking().get(0)).isNotEqualTo(alice);               // she never answered
            assertThat(done.result().ratingDeltas().values()).containsOnly(0);
        }
        assertThat(total.get(BotDifficulty.HARD)).isGreaterThan(total.get(BotDifficulty.NORMAL));
        assertThat(total.get(BotDifficulty.NORMAL)).isGreaterThan(total.get(BotDifficulty.EASY));
        assertThat(avgMs.get(BotDifficulty.HARD)).isLessThan(avgMs.get(BotDifficulty.NORMAL));
        assertThat(avgMs.get(BotDifficulty.NORMAL)).isLessThan(avgMs.get(BotDifficulty.EASY));
        assertThat(ratingStore).isEmpty();
    }
}
