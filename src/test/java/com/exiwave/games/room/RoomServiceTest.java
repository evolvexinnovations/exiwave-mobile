package com.exiwave.games.room;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.common.security.BotUsers;
import com.exiwave.games.GameRating;
import com.exiwave.games.GameRepositories;
import com.exiwave.games.GameType;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.dto.RoomDtos.*;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.games.room.engine.BotPlayer;
import com.exiwave.games.room.engine.LudoEngine;
import com.exiwave.games.room.engine.chess.ChessEngine;
import com.exiwave.games.room.engine.sudoku.SudokuEngine;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.Platform;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos.PublicProfile;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.exiwave.privacy.Decision;
import com.fasterxml.jackson.databind.JsonNode;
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

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class RoomServiceTest {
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
    @Mock RelationshipQuery relationships;

    private final Instant t0 = Instant.parse("2026-10-23T10:00:00Z");
    private Clock clock = Clock.fixed(t0, ZoneOffset.UTC);
    private final UUID alice = UUID.randomUUID(), bob = UUID.randomUUID(), carol = UUID.randomUUID(), dave = UUID.randomUUID();
    private final AuthenticatedUser aliceAuth = auth(alice), bobAuth = auth(bob), carolAuth = auth(carol), daveAuth = auth(dave);
    private final Map<UUID, GameRoom> roomStore = new LinkedHashMap<>();
    private final Map<RoomUserId, GameRoomPlayer> playerStore = new LinkedHashMap<>();
    private final Map<RoomUserId, GameRoomInvite> inviteStore = new LinkedHashMap<>();
    private final Map<GameRating.Key, GameRating> ratingStore = new HashMap<>();
    private RoomService service;

    private static AuthenticatedUser auth(UUID u) { return new AuthenticatedUser(u, UUID.randomUUID(), UUID.randomUUID()); }

    @BeforeEach
    void setUp() {
        service = newService();
        when(rooms.save(any())).thenAnswer(inv -> { GameRoom r = inv.getArgument(0); roomStore.put(r.getId(), r); return r; });
        when(rooms.findById(any())).thenAnswer(inv -> Optional.ofNullable(roomStore.get(inv.<UUID>getArgument(0))));
        when(rooms.countByHostIdAndStateIn(any(), any())).thenAnswer(inv -> {
            UUID h = inv.getArgument(0); Collection<RoomState> st = inv.getArgument(1);
            return roomStore.values().stream().filter(r -> r.getHostId().equals(h) && st.contains(r.getState())).count();
        });
        when(rooms.findFirstByRematchOfOrderByCreatedAtAsc(any())).thenAnswer(inv ->
                roomStore.values().stream().filter(r -> inv.getArgument(0).equals(r.getRematchOf())).findFirst());
        when(rooms.findMineInStates(any(), any(), any())).thenAnswer(inv -> {
            UUID u = inv.getArgument(0); Collection<RoomState> st = inv.getArgument(1);
            return roomStore.values().stream().filter(r -> st.contains(r.getState()) && playerStore.containsKey(new RoomUserId(r.getId(), u))).toList();
        });
        when(rooms.findFinishedOf(any(), any())).thenAnswer(inv -> {
            UUID u = inv.getArgument(0);
            return roomStore.values().stream().filter(r -> r.getState() == RoomState.FINISHED && playerStore.containsKey(new RoomUserId(r.getId(), u))).toList();
        });
        when(rooms.findExpiredLobbies(any(), any())).thenAnswer(inv -> roomStore.values().stream().filter(r -> r.isLobbyExpired(inv.getArgument(0))).toList());
        when(rooms.findIdsByState(any())).thenAnswer(inv -> roomStore.values().stream().filter(r -> r.getState() == inv.getArgument(0)).map(GameRoom::getId).toList());
        when(players.save(any())).thenAnswer(inv -> { GameRoomPlayer p = inv.getArgument(0); playerStore.put(p.getId(), p); return p; });
        doAnswer(inv -> { playerStore.remove(inv.<GameRoomPlayer>getArgument(0).getId()); return null; }).when(players).delete(any());
        when(players.findByIdRoomIdOrderBySeatAsc(any())).thenAnswer(inv -> playerStore.values().stream()
                .filter(p -> p.getRoomId().equals(inv.getArgument(0))).sorted(Comparator.comparingInt(GameRoomPlayer::getSeat)).toList());
        when(players.findByIdRoomIdIn(any())).thenAnswer(inv -> { Collection<UUID> ids = inv.getArgument(0); return playerStore.values().stream().filter(p -> ids.contains(p.getRoomId())).toList(); });
        when(invites.save(any())).thenAnswer(inv -> { GameRoomInvite i = inv.getArgument(0); inviteStore.put(i.getId(), i); return i; });
        when(invites.findByIdRoomId(any())).thenAnswer(inv -> inviteStore.values().stream().filter(i -> i.getRoomId().equals(inv.getArgument(0))).toList());
        when(ratings.save(any())).thenAnswer(inv -> { GameRating r = inv.getArgument(0); ratingStore.put(new GameRating.Key(r.getUserId(), r.getGame()), r); return r; });
        when(ratings.findById(any())).thenAnswer(inv -> Optional.ofNullable(ratingStore.get(inv.<GameRating.Key>getArgument(0))));
        when(ratings.findByUserIdOrderByGameAsc(any())).thenAnswer(inv -> ratingStore.values().stream().filter(r -> r.getUserId().equals(inv.getArgument(0))).toList());
        when(users.existsActive(any())).thenAnswer(inv -> !BotUsers.isBot(inv.getArgument(0)));   // as the real UserService answers
        when(users.publicProfiles(anyList())).thenAnswer(inv -> inv.<List<UUID>>getArgument(0).stream()
                .collect(Collectors.toMap(u -> u, u -> new PublicProfile(u, "User " + u.toString().substring(0, 4), "", null, null))));
        when(authz.authorize(any(), any(), eq(Channel.MESSAGE))).thenReturn(new Decision(true, true, Decision.Reason.ALLOWED, 1));
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(any())).thenAnswer(inv ->
                List.of(new Device(inv.getArgument(0), "phone", Platform.ANDROID, "1.0", t0)));
        when(relationships.isContact(any(), any())).thenReturn(true);
    }

    private RoomService newService() {
        LudoEngine ludo = new LudoEngine();
        ChessEngine chess = new ChessEngine();
        SudokuEngine sudoku = new SudokuEngine();
        return new RoomService(rooms, players, invites, ratings, challenges, List.of(ludo, chess, sudoku), new BotPlayer(ludo, chess, sudoku), users, devices, authz, relationships, rateLimiter, events, clock);
    }

    private List<DomainEvents.RealtimeFrame> frames() {
        ArgumentCaptor<Object> cap = ArgumentCaptor.forClass(Object.class);
        verify(events, atLeast(0)).publishEvent(cap.capture());
        return cap.getAllValues().stream().filter(DomainEvents.RealtimeFrame.class::isInstance).map(DomainEvents.RealtimeFrame.class::cast).toList();
    }

    private List<DomainEvents.PushRequested> pushes() {
        ArgumentCaptor<Object> cap = ArgumentCaptor.forClass(Object.class);
        verify(events, atLeast(0)).publishEvent(cap.capture());
        return cap.getAllValues().stream().filter(DomainEvents.PushRequested.class::isInstance).map(DomainEvents.PushRequested.class::cast).toList();
    }

    private static RoomFrame payload(DomainEvents.RealtimeFrame f) { return (RoomFrame) f.payload(); }

    private RoomView ludoRoom(UUID... invitees) { return service.create(aliceAuth, new CreateRoom("LUDO", null, null, null, List.of(invitees))); }

    private RoomView startedLudo() {
        RoomView v = ludoRoom(bob);
        service.join(bobAuth, v.id());
        service.ready(bobAuth, v.id(), true);
        return service.start(aliceAuth, v.id());
    }

    // ------------------------------------------------------------------ lobby

    @Test
    void createSeatsTheHostInvitesOthersAndNotifiesThem() {
        RoomView v = service.create(aliceAuth, new CreateRoom("ludo", "classic", null, 3, List.of(bob, carol, alice, bob)));
        assertThat(v.state()).isEqualTo("LOBBY");
        assertThat(v.game()).isEqualTo("LUDO");
        assertThat(v.hostId()).isEqualTo(alice);
        assertThat(v.maxPlayers()).isEqualTo(3);
        assertThat(v.minPlayers()).isEqualTo(2);
        assertThat(v.players()).hasSize(1);
        assertThat(v.players().get(0).seat()).isZero();
        assertThat(v.players().get(0).ready()).isFalse();
        assertThat(v.mySeat()).isZero();
        assertThat(v.canStart()).isFalse();
        assertThat(v.match()).isNull();
        assertThat(v.invites()).extracting(RoomInviteView::userId).containsExactlyInAnyOrder(bob, carol);
        assertThat(v.invites()).allMatch(i -> i.state().equals("PENDING"));
        assertThat(roomStore.get(v.id()).getExpiresAt()).isEqualTo(t0.plus(Duration.ofMinutes(10)));

        List<DomainEvents.RealtimeFrame> fs = frames();
        assertThat(fs).allMatch(f -> f.type().equals("game.room"));
        assertThat(fs.stream().filter(f -> payload(f).event().equals("invited")).map(DomainEvents.RealtimeFrame::userId)).containsExactlyInAnyOrder(bob, carol, alice);
        RoomFrame bobFrame = payload(fs.stream().filter(f -> f.userId().equals(bob)).findFirst().orElseThrow());
        assertThat(bobFrame.roomId()).isEqualTo(v.id());
        assertThat(bobFrame.view().mySeat()).isNull();
        assertThat(pushes()).extracting(DomainEvents.PushRequested::userId).containsExactlyInAnyOrder(bob, carol);
        assertThat(pushes().get(0).type()).isEqualTo("game.room.invite");
        assertThat(pushes().get(0).data()).containsEntry("roomId", v.id().toString()).containsEntry("game", "LUDO").containsEntry("hostId", alice.toString());
        verify(rateLimiter).check(eq("games:invite:" + alice), anyInt(), any());
    }

    @Test
    void createEnforcesAuthzLimitsAndGameRules() {
        when(authz.authorize(alice, carol, Channel.MESSAGE)).thenReturn(Decision.deny(Decision.Reason.NOT_A_CONTACT, 1));
        assertThatThrownBy(() -> ludoRoom(bob, carol)).isInstanceOf(ApiException.class).hasMessageContaining("can't invite");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("RPS", null, null, null, null))).hasMessageContaining("not a room game");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("CHESS", "TEAM", null, null, null))).hasMessageContaining("no TEAM");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("SUDOKU", "QUICK", null, null, null))).hasMessageContaining("no QUICK");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("LUDO", null, null, 5, null))).hasMessageContaining("2 to 4");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("CHESS", null, null, 3, null))).hasMessageContaining("CHESS is for 2 players");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("CHESS", null, null, null, List.of(bob, carol)))).hasMessageContaining("CHESS is for 2 players");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("LUDO", null, null, 2, List.of(bob, dave)))).hasMessageContaining("free seats");
        List<UUID> seven = new ArrayList<>(); for (int i = 0; i < 7; i++) seven.add(UUID.randomUUID());
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("SUDOKU", null, null, null, seven))).hasMessageContaining("at most 6");
        when(users.existsActive(dave)).thenReturn(false);
        assertThatThrownBy(() -> ludoRoom(dave)).hasMessageContaining("User");
        assertThat(roomStore).isEmpty();
        for (int i = 0; i < 3; i++) ludoRoom();
        assertThatThrownBy(() -> ludoRoom()).hasMessageContaining("3 open rooms");
        RoomView team = service.create(bobAuth, new CreateRoom("LUDO", "TEAM", null, 2, null));
        assertThat(team.maxPlayers()).isEqualTo(4);
        assertThat(team.minPlayers()).isEqualTo(4);
        assertThat(team.players().get(0).team()).isZero();
    }

    @Test
    void retiredGamesAreRefusedButTheirHistoryStillLoads() {
        for (String g : List.of("BLITZ", "blitz", "QUIZ")) {
            assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom(g, null, null, null, null))).isInstanceOf(ApiException.class).hasMessageContaining("retired");
            assertThatThrownBy(() -> service.solo(aliceAuth, new SoloRequest(g, null, 1, null))).hasMessageContaining("retired");
        }
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("CARROM", null, null, null, null))).hasMessageContaining("Unknown game");
        assertThat(roomStore).isEmpty();
        // a finished Blitz room from before the retirement is still readable and listed
        GameRoom old = new GameRoom(GameType.BLITZ, RoomMode.CLASSIC, RoomVisibility.PUBLIC, alice, 2, 2, null, t0.minusSeconds(3600), null);
        old.start("{}", t0.minusSeconds(3600));
        old.finish(t0.minusSeconds(3000));
        roomStore.put(old.getId(), old);
        GameRoomPlayer a = new GameRoomPlayer(old.getId(), alice, 0, null, true, t0.minusSeconds(3600)); a.result(1, 20, 16); playerStore.put(a.getId(), a);
        GameRoomPlayer b = new GameRoomPlayer(old.getId(), bob, 1, null, true, t0.minusSeconds(3600)); b.result(2, 10, -16); playerStore.put(b.getId(), b);
        assertThat(service.list(aliceAuth, "finished", 0)).singleElement().satisfies(r -> { assertThat(r.game()).isEqualTo("BLITZ"); assertThat(r.myRank()).isEqualTo(1); });
        assertThat(service.rivalry(bob).recent()).singleElement().satisfies(r -> assertThat(r.game()).isEqualTo("BLITZ"));
        assertThatThrownBy(() -> service.rematch(aliceAuth, old.getId())).hasMessageContaining("retired");
    }

    @Test
    void onlyContactsCanBeInvited() {
        when(relationships.isContact(alice, carol)).thenReturn(false);
        assertThatThrownBy(() -> ludoRoom(bob, carol)).isInstanceOf(ApiException.class)
                .hasMessageContaining("You can only invite your ExiWave contacts.")
                .satisfies(e -> assertThat(((ApiException) e).code()).isEqualTo(ErrorCode.PERMISSION_DENIED));
        assertThat(roomStore).isEmpty();
        RoomView v = ludoRoom(bob);
        assertThatThrownBy(() -> service.invite(aliceAuth, v.id(), new InviteRequest(List.of(carol)))).hasMessageContaining("ExiWave contacts");
        assertThat(inviteStore.keySet()).extracting(RoomUserId::getUserId).containsExactly(bob);
        // the contact check comes before the privacy policy, and the policy still applies to contacts
        when(authz.authorize(alice, bob, Channel.MESSAGE)).thenReturn(Decision.deny(Decision.Reason.BLOCKED_BY_RECIPIENT, 1));
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("SUDOKU", null, null, null, List.of(bob)))).hasMessageContaining("can't invite this person");
    }

    @Test
    void publicMatchmakingIsGoneAndRoomsAreAlwaysPrivate() {
        ApiException gone = RoomService.matchmakingRetired();
        assertThat(gone.code()).isEqualTo(ErrorCode.GONE);
        assertThat(gone.code().status().value()).isEqualTo(410);
        assertThat(gone.getMessage()).isEqualTo("Playing with strangers is off — invite your ExiWave friends.");
        RoomView v = service.create(aliceAuth, new CreateRoom("SUDOKU", null, "PUBLIC", 2, null));
        assertThat(v.visibility()).isEqualTo("PRIVATE");
        assertThatThrownBy(() -> service.join(daveAuth, v.id())).hasMessageContaining("weren't invited");
        assertThatThrownBy(() -> service.get(daveAuth, v.id())).hasMessageContaining("not in this room");
    }

    @Test
    void joinNeedsAnInviteAndRespectsSeats() {
        RoomView v = ludoRoom(bob);
        assertThatThrownBy(() -> service.join(carolAuth, v.id())).hasMessageContaining("weren't invited");
        assertThatThrownBy(() -> service.get(carolAuth, v.id())).hasMessageContaining("not in this room");
        clearInvocations(events);
        RoomView joined = service.join(bobAuth, v.id());
        assertThat(joined.mySeat()).isEqualTo(1);
        assertThat(joined.players()).extracting(RoomPlayerView::userId).containsExactly(alice, bob);
        assertThat(joined.invites().get(0).state()).isEqualTo("ACCEPTED");
        assertThat(frames().stream().filter(f -> payload(f).event().equals("joined")).map(DomainEvents.RealtimeFrame::userId)).containsExactlyInAnyOrder(alice, bob);
        assertThat(service.join(bobAuth, v.id()).players()).hasSize(2);                       // idempotent
        assertThat(service.get(bobAuth, v.id()).mySeat()).isEqualTo(1);

        when(authz.authorize(carol, alice, Channel.MESSAGE)).thenReturn(Decision.deny(Decision.Reason.BLOCKED_BY_RECIPIENT, 1));
        service.invite(aliceAuth, v.id(), new InviteRequest(List.of(carol)));
        assertThatThrownBy(() -> service.join(carolAuth, v.id())).hasMessageContaining("can't play");
        assertThatThrownBy(() -> service.invite(bobAuth, v.id(), new InviteRequest(List.of(dave)))).hasMessageContaining("Only the host");

        RoomView two = service.create(carolAuth, new CreateRoom("SUDOKU", null, null, 2, List.of(dave)));
        assertThat(service.join(daveAuth, two.id()).mySeat()).isEqualTo(1);
        service.invite(carolAuth, two.id(), new InviteRequest(List.of(bob)));
        assertThatThrownBy(() -> service.join(bobAuth, two.id())).hasMessageContaining("full");
    }

    @Test
    void declineClosesTheInviteAndLeaveInLobbyFreesTheSeatOrHandsOverTheRoom() {
        RoomView v = ludoRoom(bob, carol);
        RoomView declined = service.decline(carolAuth, v.id());
        assertThat(declined.invites().stream().filter(i -> i.userId().equals(carol)).findFirst().orElseThrow().state()).isEqualTo("DECLINED");
        assertThatThrownBy(() -> service.join(carolAuth, v.id())).hasMessageContaining("weren't invited");
        service.join(bobAuth, v.id());
        clearInvocations(events);
        RoomView afterHostLeft = service.leave(aliceAuth, v.id());
        assertThat(afterHostLeft.hostId()).isEqualTo(bob);
        assertThat(afterHostLeft.players()).extracting(RoomPlayerView::userId).containsExactly(bob);
        assertThat(afterHostLeft.mySeat()).isNull();
        assertThat(frames().stream().filter(f -> payload(f).event().equals("left")).map(DomainEvents.RealtimeFrame::userId)).containsExactlyInAnyOrder(alice, bob);
        assertThatThrownBy(() -> service.leave(aliceAuth, v.id())).hasMessageContaining("not in this room");
        // re-invited: the old host comes back on the first free seat
        service.invite(bobAuth, v.id(), new InviteRequest(List.of(alice)));
        assertThat(service.join(aliceAuth, v.id()).mySeat()).isZero();
        service.leave(aliceAuth, v.id());
        clearInvocations(events);
        RoomView gone = service.leave(bobAuth, v.id());
        assertThat(gone.state()).isEqualTo("ABANDONED");
        assertThat(frames().stream().map(f -> payload(f).event())).containsOnly("abandoned");
        assertThat(frames()).extracting(DomainEvents.RealtimeFrame::userId).contains(bob, carol);   // pending/declined invitees are told too
        assertThatThrownBy(() -> service.join(bobAuth, v.id())).hasMessageContaining("no longer open");
    }

    @Test
    void idleLobbiesExpireAndInvitesWithThem() {
        RoomView v = ludoRoom(bob);
        clock = Clock.fixed(t0.plus(Duration.ofMinutes(11)), ZoneOffset.UTC);
        service = newService();
        assertThatThrownBy(() -> service.join(bobAuth, v.id())).hasMessageContaining("no longer open");
        assertThat(roomStore.get(v.id()).getState()).isEqualTo(RoomState.ABANDONED);
        assertThat(inviteStore.get(new RoomUserId(v.id(), bob)).getState()).isEqualTo(InviteState.EXPIRED);
        RoomView fresh = ludoRoom();
        assertThat(service.expireLobbies()).isZero();
        clock = Clock.fixed(t0.plus(Duration.ofMinutes(22)), ZoneOffset.UTC);
        service = newService();
        assertThat(service.expireLobbies()).isEqualTo(1);
        assertThat(roomStore.get(fresh.id()).getState()).isEqualTo(RoomState.ABANDONED);
    }

    @Test
    void startNeedsTheHostEnoughPlayersAndReadyGuests() {
        RoomView v = ludoRoom(bob);
        assertThatThrownBy(() -> service.start(aliceAuth, v.id())).hasMessageContaining("at least 2");
        service.join(bobAuth, v.id());
        assertThat(service.get(aliceAuth, v.id()).canStart()).isFalse();
        assertThatThrownBy(() -> service.start(aliceAuth, v.id())).hasMessageContaining("ready");
        assertThatThrownBy(() -> service.start(bobAuth, v.id())).hasMessageContaining("Only the host");
        service.ready(bobAuth, v.id(), true);
        assertThat(service.get(aliceAuth, v.id()).canStart()).isTrue();
        assertThat(service.get(bobAuth, v.id()).canStart()).isFalse();
        clearInvocations(events);
        RoomView started = service.start(aliceAuth, v.id());
        assertThat(started.state()).isEqualTo("PLAYING");
        assertThat(started.startedAt()).isEqualTo(t0);
        assertThat(started.match()).isNotNull();
        assertThat(started.myTurn()).isTrue();
        assertThat(service.get(bobAuth, v.id()).myTurn()).isFalse();
        assertThat(service.activeRooms()).contains(v.id());
        assertThat(frames().stream().map(f -> payload(f).event())).containsOnly("started");
        assertThatThrownBy(() -> service.ready(bobAuth, v.id(), false)).hasMessageContaining("no longer open");
        assertThat(service.list(aliceAuth, "active", 0)).extracting(RoomSummary::state).containsExactly("PLAYING");
        assertThat(service.list(aliceAuth, "finished", 0)).isEmpty();
    }

    // ------------------------------------------------------------------ play

    @Test
    void actionsGoThroughTheEngineAndANonceIsNotAppliedTwice() {
        RoomView v = startedLudo();
        assertThatThrownBy(() -> service.action(bobAuth, v.id(), new ActionRequest("{\"roll\":true}"))).isInstanceOf(ApiException.class).hasMessageContaining("Not your turn");
        assertThatThrownBy(() -> service.action(carolAuth, v.id(), new ActionRequest("{\"roll\":true}"))).hasMessageContaining("not in this room");
        clearInvocations(events);
        RoomView rolled = service.action(aliceAuth, v.id(), new ActionRequest("{\"roll\":true,\"nonce\":\"n-1\"}"));
        JsonNode match = Json.MAPPER.valueToTree(rolled.match());
        assertThat(match.get("lastRoll").asInt()).isBetween(1, 6);
        assertThat(match.has("seed")).isFalse();
        int rollsAfterFirst = Json.read(roomStore.get(v.id()).getStateJson()).get("rolls").asInt();
        assertThat(rollsAfterFirst).isEqualTo(1);
        assertThat(frames().stream().map(f -> payload(f).event())).containsOnly("state");
        assertThat(frames()).extracting(DomainEvents.RealtimeFrame::userId).containsExactlyInAnyOrder(alice, bob);

        // the same nonce again: nothing happens, the current view comes back
        clearInvocations(events);
        RoomView replay = service.action(aliceAuth, v.id(), new ActionRequest("{\"roll\":true,\"nonce\":\"n-1\"}"));
        assertThat(Json.read(roomStore.get(v.id()).getStateJson()).get("rolls").asInt()).isEqualTo(1);
        assertThat(Json.MAPPER.valueToTree(replay.match()).get("lastRoll").asInt()).isEqualTo(match.get("lastRoll").asInt());
        assertThat(frames()).isEmpty();
        assertThatThrownBy(() -> service.action(aliceAuth, v.id(), new ActionRequest("{\"roll\":true,\"nonce\":\"" + "x".repeat(65) + "\"}"))).hasMessageContaining("nonce");
    }

    @Test
    void tickDrivesTimersAndDropsRoomsThatAreNoLongerPlaying() {
        RoomView v = startedLudo();
        assertThat(service.tick(v.id(), t0.plusSeconds(10))).isTrue();
        assertThat(Json.read(roomStore.get(v.id()).getStateJson()).get("rolls").asInt()).isZero();
        clearInvocations(events);
        assertThat(service.tick(v.id(), t0.plusSeconds(31))).isTrue();
        assertThat(Json.read(roomStore.get(v.id()).getStateJson()).get("rolls").asInt()).isGreaterThan(0);
        assertThat(frames().stream().map(f -> payload(f).event())).containsOnly("state");
        assertThat(service.tick(UUID.randomUUID(), t0)).isFalse();
        assertThat(service.loadActive()).contains(v.id());
    }

    @Test
    void leavingARunningTwoPlayerMatchHandsTheWinToTheOtherAndEveryoneLeavingAbandonsIt() {
        RoomView v = startedLudo();
        clearInvocations(events);
        RoomView left = service.leave(bobAuth, v.id());
        assertThat(left.state()).isEqualTo("FINISHED");
        assertThat(left.result().winnerId()).isEqualTo(alice);
        assertThat(left.result().ranking()).containsExactly(alice, bob);
        assertThat(left.players().stream().filter(p -> p.userId().equals(bob)).findFirst().orElseThrow().left()).isTrue();
        assertThat(ratingStore.get(new GameRating.Key(alice, GameType.LUDO)).getRating()).isEqualTo(1012);   // K=24
        assertThat(ratingStore.get(new GameRating.Key(bob, GameType.LUDO)).getRating()).isEqualTo(988);
        assertThat(service.activeRooms()).doesNotContain(v.id());
        assertThat(frames().stream().map(f -> payload(f).event())).containsOnly("finished");

        RoomView w = service.create(carolAuth, new CreateRoom("LUDO", null, null, null, List.of(dave)));
        service.join(daveAuth, w.id());
        service.ready(daveAuth, w.id(), true);
        service.start(carolAuth, w.id());
        // a three-seat table: one leaver keeps the game going
        RoomView x = service.create(aliceAuth, new CreateRoom("LUDO", null, null, null, List.of(bob, dave)));
        service.join(bobAuth, x.id()); service.join(daveAuth, x.id());
        service.ready(bobAuth, x.id(), true); service.ready(daveAuth, x.id(), true);
        service.start(aliceAuth, x.id());
        clearInvocations(events);
        RoomView oneGone = service.leave(bobAuth, x.id());
        assertThat(oneGone.state()).isEqualTo("PLAYING");
        assertThat(frames().stream().map(f -> payload(f).event())).containsOnly("left");
        assertThat(service.leave(daveAuth, x.id()).state()).isEqualTo("FINISHED");
        assertThat(roomStore.get(x.id()).getState()).isEqualTo(RoomState.FINISHED);
    }

    @Test
    void chessMatchFinishesOnceWithRatingsScoresAndPushes() {
        RoomView v = service.create(aliceAuth, new CreateRoom("CHESS", null, null, null, List.of(bob)));
        assertThat(v.maxPlayers()).isEqualTo(2);
        assertThat(v.casual()).isFalse();
        service.join(bobAuth, v.id());
        service.ready(bobAuth, v.id(), true);
        RoomView started = service.start(aliceAuth, v.id());
        assertThat(started.myTurn()).isTrue();                                                // seat 0 is white
        JsonNode match = Json.MAPPER.valueToTree(started.match());
        assertThat(match.get("mySide").asText()).isEqualTo("w");
        assertThat(match.get("legal").get("e2")).isNotNull();
        assertThat(Json.MAPPER.valueToTree(service.get(bobAuth, v.id()).match()).get("legal").isEmpty()).isTrue();
        assertThatThrownBy(() -> service.action(bobAuth, v.id(), new ActionRequest("{\"from\":\"e7\",\"to\":\"e5\"}"))).hasMessageContaining("Not your turn");
        assertThatThrownBy(() -> service.action(aliceAuth, v.id(), new ActionRequest("{\"from\":\"e2\",\"to\":\"e5\"}"))).hasMessageContaining("Illegal move");
        Instant now = t0.plusSeconds(3);
        clock = Clock.fixed(now, ZoneOffset.UTC); service = newService();
        RoomView afterE4 = service.action(aliceAuth, v.id(), new ActionRequest("{\"from\":\"e2\",\"to\":\"e4\",\"nonce\":\"m1\"}"));
        match = Json.MAPPER.valueToTree(afterE4.match());
        assertThat(match.get("turn").asText()).isEqualTo("b");
        assertThat(match.get("moves").get(0).asText()).isEqualTo("e4");
        assertThat(match.get("clocks").get("w").asLong()).isEqualTo(600_000 - 3_000 + 5_000);
        assertThat(afterE4.myTurn()).isFalse();
        assertThat(service.get(bobAuth, v.id()).myTurn()).isTrue();
        clearInvocations(events);
        RoomView done = service.action(bobAuth, v.id(), new ActionRequest("{\"resign\":true}"));
        assertThat(done.state()).isEqualTo("FINISHED");
        assertThat(done.result().winnerId()).isEqualTo(alice);
        assertThat(done.result().ranking()).containsExactly(alice, bob);
        assertThat(done.result().scores()).containsEntry(alice, 1).containsEntry(bob, 0);
        assertThat(done.result().ratingDeltas()).containsEntry(alice, 16).containsEntry(bob, -16);           // K=32
        assertThat(Json.MAPPER.valueToTree(done.match()).get("result").get("reason").asText()).isEqualTo("resignation");
        RoomPlayerView bobRow = done.players().stream().filter(p -> p.userId().equals(bob)).findFirst().orElseThrow();
        assertThat(bobRow.resultRank()).isEqualTo(2);
        assertThat(bobRow.ratingDelta()).isEqualTo(-16);
        GameRating ar = ratingStore.get(new GameRating.Key(alice, GameType.CHESS));
        assertThat(ar.getRating()).isEqualTo(1016);
        assertThat(ar.getWins()).isEqualTo(1);
        assertThat(ar.getStreak()).isEqualTo(1);
        assertThat(ratingStore.get(new GameRating.Key(bob, GameType.CHESS)).getLosses()).isEqualTo(1);
        assertThat(frames().stream().map(f -> payload(f).event())).containsOnly("finished");
        assertThat(pushes().stream().filter(p -> p.type().equals("game.room.finished")).map(DomainEvents.PushRequested::userId)).containsExactlyInAnyOrder(alice, bob);
        assertThat(service.list(aliceAuth, "finished", 0)).singleElement().satisfies(s -> {
            assertThat(s.myRank()).isEqualTo(1);
            assertThat(s.myRatingDelta()).isEqualTo(16);
        });

        // a second settlement is impossible: the room already left PLAYING
        RoomService.Ctx ctx = new RoomService.Ctx(roomStore.get(v.id()), new ArrayList<>(players.findByIdRoomIdOrderBySeatAsc(v.id())), new ArrayList<>());
        assertThatThrownBy(() -> service.settleIfFinished(ctx, now)).isInstanceOf(ApiException.class);
        assertThat(service.tick(v.id(), now.plusSeconds(60))).isFalse();
        assertThat(ratingStore.get(new GameRating.Key(alice, GameType.CHESS)).getRating()).isEqualTo(1016);
        assertThatThrownBy(() -> service.action(aliceAuth, v.id(), new ActionRequest("{\"from\":\"d2\",\"to\":\"d4\"}"))).hasMessageContaining("isn't in progress");

        RivalryView rivalry = service.rivalry(bob);
        assertThat(rivalry.losses()).isEqualTo(1);
        assertThat(rivalry.mostPlayedGame()).isEqualTo("CHESS");
        assertThat(rivalry.recent()).singleElement().satisfies(r -> { assertThat(r.roomId()).isEqualTo(v.id()); assertThat(r.outcome()).isEqualTo("lost"); });
        ProfileView profile = service.profile(alice);
        assertThat(profile.played()).isEqualTo(1);
        assertThat(profile.wins()).isEqualTo(1);
        assertThat(profile.winRate()).isEqualTo(1.0);
        assertThat(profile.tier()).isEqualTo("Bronze");
        assertThat(profile.ratings()).hasSize(GameType.values().length);
    }

    @Test
    void chessDrawByAgreementSplitsThePointAndShowsAsADraw() {
        RoomView v = service.create(aliceAuth, new CreateRoom("CHESS", null, null, 2, List.of(bob)));
        service.join(bobAuth, v.id());
        service.ready(bobAuth, v.id(), true);
        service.start(aliceAuth, v.id());
        assertThatThrownBy(() -> service.action(bobAuth, v.id(), new ActionRequest("{\"acceptDraw\":true}"))).hasMessageContaining("No draw offer");
        RoomView offered = service.action(aliceAuth, v.id(), new ActionRequest("{\"offerDraw\":true}"));
        assertThat(Json.MAPPER.valueToTree(offered.match()).get("drawOffer").asInt()).isZero();
        RoomView done = service.action(bobAuth, v.id(), new ActionRequest("{\"acceptDraw\":true}"));
        assertThat(done.state()).isEqualTo("FINISHED");
        assertThat(done.result().winnerId()).isEqualTo(alice);                                  // first in ranking order, both rank 1
        assertThat(done.players()).allMatch(p -> p.resultRank() == 1 && p.ratingDelta() == 0);
        assertThat(ratingStore.get(new GameRating.Key(alice, GameType.CHESS)).getDraws()).isEqualTo(1);
        assertThat(ratingStore.get(new GameRating.Key(alice, GameType.CHESS)).getRating()).isEqualTo(1000);
        assertThat(service.rivalry(alice).draws()).isEqualTo(1);
        assertThat(service.rivalry(alice).recent().get(0).outcome()).isEqualTo("draw");
    }

    @Test
    void sudokuRaceBetweenFriendsIsRatedWithKTwentyFour() {
        RoomView v = service.create(aliceAuth, new CreateRoom("SUDOKU", null, null, 2, List.of(bob), null, "easy", null));
        assertThat(v.difficulty()).isEqualTo("EASY");
        assertThat(v.casual()).isFalse();
        service.join(bobAuth, v.id());
        service.ready(bobAuth, v.id(), true);
        RoomView started = service.start(aliceAuth, v.id());
        JsonNode match = Json.MAPPER.valueToTree(started.match());
        assertThat(match.get("difficulty").asText()).isEqualTo("EASY");
        assertThat(match.get("givens").asText().chars().filter(ch -> ch != '0').count()).isEqualTo(40);
        assertThat(match.has("solution")).isFalse();
        assertThat(started.myTurn()).isTrue();
        assertThat(service.get(bobAuth, v.id()).myTurn()).isTrue();                             // everyone acts at once
        String solution = Json.read(roomStore.get(v.id()).getStateJson()).get("solution").asText();
        String givens = match.get("givens").asText();
        // alice fills every cell correctly; the race ends as she completes
        RoomView last = started;
        for (int i = 0; i < 81; i++) {
            if (givens.charAt(i) != '0') continue;
            last = service.action(aliceAuth, v.id(), new ActionRequest("{\"r\":" + i / 9 + ",\"c\":" + i % 9 + ",\"v\":" + solution.charAt(i) + "}"));
        }
        assertThat(last.state()).isEqualTo("FINISHED");
        assertThat(last.result().winnerId()).isEqualTo(alice);
        assertThat(last.result().ratingDeltas()).containsEntry(alice, 12).containsEntry(bob, -12);           // K=24
        assertThat(Json.MAPPER.valueToTree(last.match()).get("mine").get("done").asBoolean()).isTrue();
        assertThat(ratingStore.get(new GameRating.Key(alice, GameType.SUDOKU)).getRating()).isEqualTo(1012);
    }

    @Test
    void soloSudokuIsACasualOneSeatRoomThatEndsOnCompletion() {
        RoomView v = service.solo(aliceAuth, new SoloRequest("SUDOKU", null, 0, "hard"));
        assertThat(v.state()).isEqualTo("PLAYING");
        assertThat(v.casual()).isTrue();
        assertThat(v.maxPlayers()).isEqualTo(1);
        assertThat(v.players()).hasSize(1);
        assertThat(v.difficulty()).isEqualTo("HARD");
        JsonNode match = Json.MAPPER.valueToTree(v.match());
        assertThat(match.get("givens").asText().chars().filter(ch -> ch != '0').count()).isEqualTo(26);
        assertThat(match.get("others")).isEmpty();
        String solution = Json.read(roomStore.get(v.id()).getStateJson()).get("solution").asText();
        String givens = match.get("givens").asText();
        RoomView last = v;
        for (int i = 0; i < 81; i++) {
            if (givens.charAt(i) != '0') continue;
            last = service.action(aliceAuth, v.id(), new ActionRequest("{\"r\":" + i / 9 + ",\"c\":" + i % 9 + ",\"v\":" + solution.charAt(i) + "}"));
        }
        assertThat(last.state()).isEqualTo("FINISHED");
        assertThat(last.result().winnerId()).isEqualTo(alice);
        assertThat(last.players().get(0).ratingDelta()).isZero();
        assertThat(ratingStore).isEmpty();
        assertThat(service.rivalry(alice).recent()).singleElement().satisfies(r -> assertThat(r.vsComputer()).isFalse());
        assertThat(service.list(aliceAuth, "finished", 0)).singleElement().satisfies(r -> assertThat(r.casual()).isTrue());
    }

    @Test
    void rematchCreatesOneNewRoomWithTheSamePlayersInvited() {
        RoomView v = startedLudo();
        assertThatThrownBy(() -> service.rematch(bobAuth, v.id())).hasMessageContaining("finished");
        service.leave(bobAuth, v.id());
        assertThatThrownBy(() -> service.rematch(carolAuth, v.id())).hasMessageContaining("not in this room");
        clearInvocations(events);
        RoomView re = service.rematch(bobAuth, v.id());
        assertThat(re.id()).isNotEqualTo(v.id());
        assertThat(re.rematchOf()).isEqualTo(v.id());
        assertThat(re.hostId()).isEqualTo(bob);
        assertThat(re.state()).isEqualTo("LOBBY");
        assertThat(re.game()).isEqualTo("LUDO");
        assertThat(re.invites()).extracting(RoomInviteView::userId).containsExactly(alice);
        assertThat(frames().stream().filter(f -> f.userId().equals(alice)).map(f -> payload(f).event())).containsExactly("rematch");
        assertThat(pushes()).extracting(DomainEvents.PushRequested::type).containsExactly("game.room.invite");
        assertThat(pushes().get(0).data()).containsEntry("rematchOf", v.id().toString());
        assertThat(service.rematch(aliceAuth, v.id()).id()).isEqualTo(re.id());               // one rematch room per source
        assertThat(service.join(aliceAuth, re.id()).mySeat()).isEqualTo(1);
    }

    // ------------------------------------------------------------------ computer players

    private static List<RoomPlayerView> botsOf(RoomView v) { return v.players().stream().filter(RoomPlayerView::bot).toList(); }

    @Test
    void soloRoomStartsImmediatelyWithBotsSeatedReadyAndNamed() {
        clearInvocations(events);
        RoomView v = service.solo(aliceAuth, new SoloRequest("ludo", "quick", 2, "hard"));
        assertThat(v.state()).isEqualTo("PLAYING");
        assertThat(v.visibility()).isEqualTo("PRIVATE");
        assertThat(v.hostId()).isEqualTo(alice);
        assertThat(v.casual()).isTrue();
        assertThat(v.difficulty()).isEqualTo("HARD");
        assertThat(v.maxPlayers()).isEqualTo(3);
        assertThat(v.mySeat()).isZero();
        assertThat(v.myTurn()).isTrue();
        assertThat(v.match()).isNotNull();
        assertThat(v.invites()).isEmpty();
        assertThat(v.players()).extracting(RoomPlayerView::seat).containsExactly(0, 1, 2);
        assertThat(botsOf(v)).extracting(RoomPlayerView::userId).containsExactly(BotUsers.ALL.get(1).id(), BotUsers.ALL.get(0).id());
        assertThat(botsOf(v)).extracting(RoomPlayerView::displayName).containsExactly("Exi Bot Pixel", "Exi Bot Nova");
        assertThat(botsOf(v)).allMatch(RoomPlayerView::ready);
        assertThat(v.players().get(0).bot()).isFalse();
        assertThat(v.players().get(0).displayName()).isNull();
        assertThat(service.activeRooms()).contains(v.id());
        assertThat(roomStore.get(v.id()).getDifficulty()).isEqualTo(com.exiwave.games.room.engine.BotDifficulty.HARD);
        // frames only reach the human
        assertThat(frames()).isNotEmpty().allMatch(f -> f.userId().equals(alice));
        assertThat(frames().stream().map(f -> payload(f).event())).containsOnly("started");
        assertThat(service.list(aliceAuth, "active", 0)).singleElement().satisfies(r -> { assertThat(r.casual()).isTrue(); assertThat(r.difficulty()).isEqualTo("HARD"); });

        RoomView chess = service.solo(aliceAuth, new SoloRequest("CHESS", null, 3, null));
        assertThat(chess.players()).hasSize(2);                                                // chess always takes exactly one bot
        assertThat(chess.difficulty()).isEqualTo("NORMAL");
        assertThat(chess.myTurn()).isTrue();
        assertThatThrownBy(() -> service.solo(aliceAuth, new SoloRequest("CHESS", "TEAM", 1, null))).hasMessageContaining("no TEAM");
        assertThatThrownBy(() -> service.solo(aliceAuth, new SoloRequest("LUDO", null, 1, "brutal"))).hasMessageContaining("EASY, NORMAL or HARD");
        assertThatThrownBy(() -> service.solo(aliceAuth, new SoloRequest("LUDO", null, 4, null))).hasMessageContaining("1 to 3");
        assertThatThrownBy(() -> service.solo(aliceAuth, new SoloRequest("RPS", null, 1, null))).hasMessageContaining("not a room game");
        service.solo(aliceAuth, new SoloRequest("LUDO", null, 1, null));
        assertThatThrownBy(() -> service.solo(aliceAuth, new SoloRequest("LUDO", null, 1, null))).hasMessageContaining("3 open rooms");
    }

    @Test
    void soloTeamLudoPairsTheHumanWithABotPartner() {
        RoomView v = service.solo(aliceAuth, new SoloRequest("LUDO", "TEAM", null, null));
        assertThat(v.mode()).isEqualTo("TEAM");
        assertThat(v.players()).hasSize(4);
        assertThat(botsOf(v)).hasSize(3);
        Map<Integer, Integer> teams = v.players().stream().collect(Collectors.toMap(RoomPlayerView::seat, RoomPlayerView::team));
        assertThat(teams).containsEntry(0, 0).containsEntry(2, 0).containsEntry(1, 1).containsEntry(3, 1);
        assertThat(v.players().stream().filter(p -> p.seat() == 2).findFirst().orElseThrow().bot()).isTrue();
        JsonNode match = Json.MAPPER.valueToTree(v.match());
        assertThat(match.get("mode").asText()).isEqualTo("TEAM");
        assertThat(match.get("teams").get("2").asInt()).isZero();
    }

    @Test
    void botsTakeTheHighSeatsSoEachInvitedFriendGetsABotPartnerInTeamMode() {
        RoomView v = service.create(aliceAuth, new CreateRoom("LUDO", "TEAM", null, null, List.of(bob), 2, null, null));
        assertThat(v.state()).isEqualTo("LOBBY");
        assertThat(v.casual()).isTrue();
        assertThat(v.difficulty()).isEqualTo("NORMAL");
        assertThat(botsOf(v)).extracting(RoomPlayerView::seat).containsExactly(2, 3);
        assertThat(v.canStart()).isFalse();                                                   // bob's seat is still empty
        RoomView joined = service.join(bobAuth, v.id());
        assertThat(joined.mySeat()).isEqualTo(1);
        assertThat(joined.players().stream().filter(p -> p.seat() == 1).findFirst().orElseThrow().team()).isEqualTo(1);
        service.ready(bobAuth, v.id(), true);
        RoomView started = service.start(aliceAuth, v.id());
        assertThat(started.state()).isEqualTo("PLAYING");
        Map<Integer, Boolean> botBySeat = started.players().stream().collect(Collectors.toMap(RoomPlayerView::seat, RoomPlayerView::bot));
        assertThat(botBySeat).containsEntry(0, false).containsEntry(1, false).containsEntry(2, true).containsEntry(3, true);
        Map<Integer, Integer> teams = started.players().stream().collect(Collectors.toMap(RoomPlayerView::seat, RoomPlayerView::team));
        assertThat(teams).containsEntry(0, 0).containsEntry(2, 0).containsEntry(1, 1).containsEntry(3, 1);
        assertThat(frames()).extracting(DomainEvents.RealtimeFrame::userId).containsOnly(alice, bob);
    }

    @Test
    void fillWithBotsLetsTheHostStartAloneAndRespectsSeatArithmetic() {
        RoomView v = service.create(aliceAuth, new CreateRoom("SUDOKU", null, null, 4, null, 1, "easy", true));
        assertThat(botsOf(v)).extracting(RoomPlayerView::seat).containsExactly(3);
        assertThat(v.canStart()).isTrue();
        RoomView started = service.start(aliceAuth, v.id());
        assertThat(started.state()).isEqualTo("PLAYING");
        assertThat(started.players()).hasSize(4);
        assertThat(botsOf(started)).extracting(RoomPlayerView::displayName).containsExactlyInAnyOrder("Exi Bot Nova", "Exi Bot Pixel", "Exi Bot Zed");
        assertThat(started.difficulty()).isEqualTo("EASY");

        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("LUDO", null, null, 2, List.of(bob), 1, null, null))).hasMessageContaining("free seats");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateRoom("LUDO", null, null, null, null, 4, null, null))).hasMessageContaining("0 to 3");
        RoomView human = service.create(aliceAuth, new CreateRoom("LUDO", null, null, null, List.of(bob)));
        assertThat(human.casual()).isFalse();
        assertThat(human.difficulty()).isNull();
        assertThat(human.players()).singleElement().satisfies(p -> assertThat(p.bot()).isFalse());
    }

    @Test
    void botsCannotBeInvitedAndARoomLeftToBotsIsAbandoned() {
        UUID bot = BotUsers.ALL.get(0).id();
        assertThatThrownBy(() -> ludoRoom(bot)).isInstanceOf(ApiException.class).hasMessageContaining("User");
        RoomView v = ludoRoom();
        assertThatThrownBy(() -> service.invite(aliceAuth, v.id(), new InviteRequest(List.of(bot)))).hasMessageContaining("User");
        assertThat(inviteStore).isEmpty();
        // the only human leaving a bot lobby or match ends it: bots don't wait or play on alone
        RoomView lobby = service.create(aliceAuth, new CreateRoom("LUDO", null, null, null, null, 2, null, null));
        assertThat(service.leave(aliceAuth, lobby.id()).state()).isEqualTo("ABANDONED");
        RoomView solo = service.solo(aliceAuth, new SoloRequest("LUDO", null, 1, null));
        clearInvocations(events);
        assertThat(service.leave(aliceAuth, solo.id()).state()).isEqualTo("ABANDONED");
        assertThat(service.activeRooms()).doesNotContain(solo.id());
        assertThat(frames()).extracting(DomainEvents.RealtimeFrame::userId).containsOnly(alice);
        assertThat(ratingStore).isEmpty();
        assertThatThrownBy(() -> service.profile(bot)).hasMessageContaining("User");
    }

    @Test
    void casualMatchesSettleWithoutTouchingRatingsAndShowAsVersusComputer() {
        // alice + bob + one bot racing a Sudoku; neither human enters a digit, the bot fills its grid on the ticker
        RoomView v = service.create(aliceAuth, new CreateRoom("SUDOKU", null, null, 3, List.of(bob), 1, "HARD", null));
        service.join(bobAuth, v.id());
        service.ready(bobAuth, v.id(), true);
        service.start(aliceAuth, v.id());
        Instant now = t0;
        for (int i = 0; i < 600 && roomStore.get(v.id()).getState() == RoomState.PLAYING; i++) { now = now.plusSeconds(1); service.tick(v.id(), now); }
        assertThat(roomStore.get(v.id()).getState()).isEqualTo(RoomState.FINISHED);
        RoomView done = service.get(bobAuth, v.id());
        assertThat(done.casual()).isTrue();
        assertThat(done.result().winnerId()).isEqualTo(BotUsers.ALL.get(0).id());
        assertThat(done.result().ratingDeltas().values()).containsOnly(0);
        assertThat(done.players()).allMatch(p -> p.ratingDelta() == 0 && p.resultRank() != null);
        assertThat(ratingStore).isEmpty();
        verify(ratings, never()).save(any());
        assertThat(pushes().stream().filter(p -> p.type().equals("game.room.finished")).map(DomainEvents.PushRequested::userId)).containsExactlyInAnyOrder(alice, bob);
        assertThat(service.list(aliceAuth, "finished", 0)).singleElement().satisfies(r -> { assertThat(r.casual()).isTrue(); assertThat(r.myRatingDelta()).isZero(); });
        assertThat(service.rivalry(alice).recent()).singleElement().satisfies(r -> { assertThat(r.vsComputer()).isTrue(); assertThat(r.outcome()).isEqualTo("lost"); });
        ProfileView profile = service.profile(alice);
        assertThat(profile.played()).isZero();
        assertThat(profile.ratings()).allMatch(r -> r.wins() == 0 && r.losses() == 0 && r.rating() == GameRating.START_RATING);

        // a rematch brings the same bot back
        RoomView re = service.rematch(aliceAuth, v.id());
        assertThat(re.state()).isEqualTo("LOBBY");
        assertThat(re.casual()).isTrue();
        assertThat(re.difficulty()).isEqualTo("HARD");
        assertThat(botsOf(re)).hasSize(1);
        assertThat(re.invites()).extracting(RoomInviteView::userId).containsExactly(bob);
        // and a solo rematch starts straight away
        RoomView solo = service.solo(carolAuth, new SoloRequest("LUDO", null, 1, null));
        service.leave(carolAuth, solo.id());
        assertThatThrownBy(() -> service.rematch(carolAuth, solo.id())).hasMessageContaining("finished");  // abandoned, not finished
    }

    // ------------------------------------------------------------------ tester round 23 Nov

    @Test
    void ludoColoursAreUniqueAndPickedInTheLobby() {
        RoomView v = ludoRoom(bob, carol);
        service.join(bobAuth, v.id());
        assertThat(service.get(bobAuth, v.id()).mySeat()).isEqualTo(1);
        // bob takes blue (seat 3); alice can't take it any more, carol joining gets a free colour
        assertThat(service.color(bobAuth, v.id(), 3).mySeat()).isEqualTo(3);
        assertThatThrownBy(() -> service.color(aliceAuth, v.id(), 3)).hasMessageContaining("taken");
        assertThat(service.color(aliceAuth, v.id(), 2).mySeat()).isEqualTo(2);
        assertThat(service.join(carolAuth, v.id()).mySeat()).isZero();
        assertThatThrownBy(() -> service.color(carolAuth, v.id(), 2)).hasMessageContaining("taken");
        assertThatThrownBy(() -> service.color(carolAuth, v.id(), 4)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.color(daveAuth, v.id(), 1)).hasMessageContaining("not in this room");
        RoomView seen = service.get(aliceAuth, v.id());
        assertThat(seen.players()).extracting(RoomPlayerView::seat).containsExactlyInAnyOrder(0, 2, 3);
        // everyone ready (host included) and nobody still invited: the match starts by itself, seats = colours
        service.ready(bobAuth, v.id(), true);
        service.ready(carolAuth, v.id(), true);
        assertThat(roomStore.get(v.id()).getState()).isEqualTo(RoomState.LOBBY);
        RoomView started = service.ready(aliceAuth, v.id(), true);
        assertThat(started.state()).isEqualTo("PLAYING");
        JsonNode m = Json.MAPPER.valueToTree(started.match());
        assertThat(m.get("seats").toString()).isEqualTo("[0,2,3]");
        assertThat(m.get("turnSeat").asInt()).isZero();
        assertThatThrownBy(() -> service.color(aliceAuth, v.id(), 1)).hasMessageContaining("no longer open");
        // only the player whose turn it is may roll
        assertThatThrownBy(() -> service.action(bobAuth, v.id(), new ActionRequest("{\"roll\":true}"))).hasMessageContaining("Not your turn");
        // chess has no colours to pick
        RoomView chess = service.create(aliceAuth, new CreateRoom("CHESS", null, null, 2, List.of(dave)));
        assertThatThrownBy(() -> service.color(aliceAuth, chess.id(), 1)).hasMessageContaining("Ludo");
    }

    @Test
    void autoStartWaitsForPendingInvitesAndTheHost() {
        RoomView v = ludoRoom(bob, carol);
        service.join(bobAuth, v.id());
        service.ready(aliceAuth, v.id(), true);
        service.ready(bobAuth, v.id(), true);
        assertThat(roomStore.get(v.id()).getState()).as("carol is still invited").isEqualTo(RoomState.LOBBY);
        service.decline(carolAuth, v.id());
        service.ready(bobAuth, v.id(), false);
        assertThat(service.ready(bobAuth, v.id(), true).state()).isEqualTo("PLAYING");
    }

    @Test
    void aLeaverNoLongerSeesTheMatchAndIsNotFramedWhileTheOthersPlayOn() {
        RoomView x = service.create(aliceAuth, new CreateRoom("LUDO", null, null, null, List.of(bob, dave)));
        service.join(bobAuth, x.id()); service.join(daveAuth, x.id());
        service.ready(bobAuth, x.id(), true); service.ready(daveAuth, x.id(), true);
        service.start(aliceAuth, x.id());
        clearInvocations(events);
        RoomView gone = service.leave(bobAuth, x.id());
        assertThat(gone.state()).isEqualTo("PLAYING");
        assertThat(frames()).extracting(DomainEvents.RealtimeFrame::userId).containsOnly(alice, dave);
        assertThat(service.list(bobAuth, "active", 0)).isEmpty();
        assertThat(service.list(aliceAuth, "active", 0)).singleElement().satisfies(r -> assertThat(r.state()).isEqualTo("PLAYING"));
        assertThat(service.list(daveAuth, "active", 0)).hasSize(1);
        clearInvocations(events);
        service.tick(x.id(), t0.plusSeconds(31));       // the game goes on for the others
        assertThat(frames()).extracting(DomainEvents.RealtimeFrame::userId).doesNotContain(bob).isNotEmpty();
        service.leave(daveAuth, x.id());
        assertThat(service.list(bobAuth, "finished", 0)).isEmpty();
        assertThat(service.list(aliceAuth, "finished", 0)).hasSize(1);
    }

    @Test
    void anIdlePlayerIsPlayedByTheRobotFiveTimesThenEliminated() {
        RoomView x = service.create(aliceAuth, new CreateRoom("LUDO", null, null, null, List.of(bob, dave)));
        service.join(bobAuth, x.id()); service.join(daveAuth, x.id());
        service.ready(bobAuth, x.id(), true); service.ready(daveAuth, x.id(), true);
        service.start(aliceAuth, x.id());
        Instant now = t0;
        boolean sawAway = false;
        for (int i = 0; i < 400 && roomStore.get(x.id()).getState() == RoomState.PLAYING; i++) {
            JsonNode s = Json.read(roomStore.get(x.id()).getStateJson());
            if (s.withArray("eliminated").size() > 0) break;
            if (s.withArray("away").size() > 0) sawAway = true;
            now = Instant.ofEpochMilli(s.path("turnEndsAt").asLong());
            service.tick(x.id(), now);
        }
        JsonNode s = Json.read(roomStore.get(x.id()).getStateJson());
        assertThat(sawAway).isTrue();
        assertThat(s.withArray("eliminated").size()).isPositive();
        int out = s.withArray("eliminated").get(0).asInt();
        assertThat(s.get("tokens").get(String.valueOf(out)).size()).isZero();
        assertThat(s.path("robotTurns").path(String.valueOf(out)).asInt()).isEqualTo(LudoEngine.MAX_ROBOT_TURNS);
        // the eliminated player still follows the match (and will see the final ranking) but can't act
        UUID outUser = roomStore.get(x.id()) == null ? null : playerStore.values().stream().filter(p -> p.getRoomId().equals(x.id()) && p.getSeat() == out).findFirst().orElseThrow().getUserId();
        AuthenticatedUser outAuth = outUser.equals(alice) ? aliceAuth : outUser.equals(bob) ? bobAuth : daveAuth;
        assertThat(service.get(outAuth, x.id()).myTurn()).isFalse();
        assertThatThrownBy(() -> service.action(outAuth, x.id(), new ActionRequest("{\"roll\":true}"))).hasMessageContaining("eliminated");
    }
}
