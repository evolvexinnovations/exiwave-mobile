package com.exiwave.games;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.ContactRepository;
import com.exiwave.games.dto.GameDtos.*;
import com.exiwave.games.engine.QuizEngine;
import com.exiwave.games.engine.RpsEngine;
import com.exiwave.games.engine.TicTacToeEngine;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos.PublicProfile;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.exiwave.privacy.Decision;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Pageable;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class GameServiceTest {
    @Mock GameRepositories.Challenges challenges;
    @Mock GameRepositories.Ratings ratings;
    @Mock UserService users;
    @Mock DeviceRepository devices;
    @Mock ContactRepository contacts;
    @Mock CommunicationAuthorizationService authz;
    @Mock ApplicationEventPublisher events;

    private final Instant t0 = Instant.parse("2026-10-23T10:00:00Z");
    private Clock clock = Clock.fixed(t0, ZoneOffset.UTC);
    private final UUID alice = UUID.randomUUID(), bob = UUID.randomUUID(), carol = UUID.randomUUID();
    private final AuthenticatedUser aliceAuth = new AuthenticatedUser(alice, UUID.randomUUID(), UUID.randomUUID());
    private final AuthenticatedUser bobAuth = new AuthenticatedUser(bob, UUID.randomUUID(), UUID.randomUUID());
    private final AuthenticatedUser carolAuth = new AuthenticatedUser(carol, UUID.randomUUID(), UUID.randomUUID());
    private final Map<UUID, GameChallenge> store = new HashMap<>();
    private final Map<GameRating.Key, GameRating> ratingStore = new HashMap<>();
    private final ObjectMapper mapper = new ObjectMapper();
    private GameService service;

    @BeforeEach
    void setUp() {
        service = newService();
        when(challenges.save(any())).thenAnswer(inv -> { GameChallenge c = inv.getArgument(0); store.put(c.getId(), c); return c; });
        when(challenges.findById(any())).thenAnswer(inv -> Optional.ofNullable(store.get(inv.<UUID>getArgument(0))));
        when(challenges.countPendingBy(any())).thenReturn(0L);
        when(challenges.findMineInStates(any(), any(), any())).thenAnswer(inv -> {
            UUID u = inv.getArgument(0); Collection<ChallengeState> states = inv.getArgument(1);
            return store.values().stream().filter(c -> c.isParticipant(u) && states.contains(c.getState())).toList();
        });
        when(ratings.save(any())).thenAnswer(inv -> { GameRating r = inv.getArgument(0); ratingStore.put(new GameRating.Key(r.getUserId(), r.getGame()), r); return r; });
        when(ratings.findById(any())).thenAnswer(inv -> Optional.ofNullable(ratingStore.get(inv.<GameRating.Key>getArgument(0))));
        when(users.existsActive(any())).thenReturn(true);
        when(authz.authorize(any(), any(), eq(Channel.MESSAGE))).thenReturn(new Decision(true, true, Decision.Reason.ALLOWED, 1));
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(any())).thenAnswer(inv ->
                List.of(new Device(inv.getArgument(0), "phone", com.exiwave.identity.Platform.ANDROID, "1.0", t0)));
    }

    private GameService newService() {
        return new GameService(challenges, ratings, List.of(new TicTacToeEngine(), new RpsEngine(), new QuizEngine()), users, devices, contacts, authz, events, clock);
    }

    private List<Object> published() {
        ArgumentCaptor<Object> cap = ArgumentCaptor.forClass(Object.class);
        verify(events, atLeast(0)).publishEvent(cap.capture());
        return cap.getAllValues();
    }

    private ChallengeView ticTacToe(int bestOf) { return service.create(aliceAuth, new CreateChallenge(bob, "TICTACTOE", bestOf)); }

    @Test
    void createIsPendingFor24hAndNotifiesOpponent() {
        ChallengeView v = ticTacToe(1);
        assertThat(v.state()).isEqualTo("PENDING");
        assertThat(v.challengerId()).isEqualTo(alice);
        assertThat(v.opponentId()).isEqualTo(bob);
        assertThat(v.expiresAt()).isEqualTo(t0.plus(Duration.ofHours(24)));
        assertThat(v.matchState()).isNull();
        assertThat(v.myTurn()).isFalse();
        List<Object> ev = published();
        DomainEvents.RealtimeFrame frame = ev.stream().filter(DomainEvents.RealtimeFrame.class::isInstance).map(DomainEvents.RealtimeFrame.class::cast).findFirst().orElseThrow();
        assertThat(frame.userId()).isEqualTo(bob);
        assertThat(frame.type()).isEqualTo("game.challenge");
        assertThat(((ChallengeView) frame.payload()).myTurn()).isTrue();
        DomainEvents.PushRequested push = ev.stream().filter(DomainEvents.PushRequested.class::isInstance).map(DomainEvents.PushRequested.class::cast).findFirst().orElseThrow();
        assertThat(push.userId()).isEqualTo(bob);
        assertThat(push.type()).isEqualTo("game.challenge");
        assertThat(push.data()).containsEntry("challengeId", v.id().toString()).containsEntry("game", "TICTACTOE");
    }

    @Test
    void createRejectsSelfUnauthorizedAndBadBestOf() {
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateChallenge(alice, "RPS", 1))).isInstanceOf(ApiException.class).hasMessageContaining("yourself");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateChallenge(bob, "RPS", 2))).hasMessageContaining("bestOf");
        when(authz.authorize(alice, bob, Channel.MESSAGE)).thenReturn(Decision.deny(Decision.Reason.NOT_A_CONTACT, 1));
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateChallenge(bob, "RPS", 1))).hasMessageContaining("can't challenge");
        verify(challenges, never()).save(any());
    }

    @Test
    void onlyTheOpponentCanAcceptAndOutsidersSeeNothing() {
        ChallengeView v = ticTacToe(1);
        assertThatThrownBy(() -> service.accept(aliceAuth, v.id())).hasMessageContaining("challenged person");
        assertThatThrownBy(() -> service.accept(carolAuth, v.id())).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.get(carolAuth, v.id())).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.move(carolAuth, v.id(), new MoveRequest("{\"cell\":0}"))).isInstanceOf(ApiException.class);
    }

    @Test
    void declineClosesTheChallenge() {
        ChallengeView v = ticTacToe(1);
        ChallengeView d = service.decline(bobAuth, v.id());
        assertThat(d.state()).isEqualTo("DECLINED");
        assertThatThrownBy(() -> service.accept(bobAuth, v.id())).hasMessageContaining("no longer open");
        assertThat(published().stream().filter(DomainEvents.RealtimeFrame.class::isInstance).map(e -> ((DomainEvents.RealtimeFrame) e).type())).contains("game.update");
    }

    @Test
    void expiredChallengeCannotBeAcceptedAndDropsOutOfTheList() {
        ChallengeView v = ticTacToe(1);
        clock = Clock.fixed(t0.plus(Duration.ofHours(25)), ZoneOffset.UTC);
        service = newService();
        assertThat(service.mine(bobAuth)).isEmpty();
        assertThat(store.get(v.id()).getState()).isEqualTo(ChallengeState.EXPIRED);
        assertThatThrownBy(() -> service.accept(bobAuth, v.id())).hasMessageContaining("no longer open");
    }

    @Test
    void fullTicTacToeLifecycleSettlesRatingsAndStreaks() throws Exception {
        ChallengeView v = ticTacToe(1);
        ChallengeView accepted = service.accept(bobAuth, v.id());
        assertThat(accepted.state()).isEqualTo("ACCEPTED");
        assertThat(accepted.matchState()).isNotNull();
        assertThat(accepted.myTurn()).isFalse();                 // X (alice) starts
        assertThat(service.get(aliceAuth, v.id()).myTurn()).isTrue();
        assertThat(published().stream().filter(DomainEvents.PushRequested.class::isInstance).map(e -> ((DomainEvents.PushRequested) e).type())).contains("game.accepted");

        assertThatThrownBy(() -> service.move(bobAuth, v.id(), new MoveRequest("{\"cell\":0}"))).hasMessageContaining("Not your turn");
        service.move(aliceAuth, v.id(), new MoveRequest("{\"cell\":0}"));
        service.move(bobAuth, v.id(), new MoveRequest("{\"cell\":3}"));
        service.move(aliceAuth, v.id(), new MoveRequest("{\"cell\":1}"));
        service.move(bobAuth, v.id(), new MoveRequest("{\"cell\":4}"));
        clearInvocations(events);
        ChallengeView done = service.move(aliceAuth, v.id(), new MoveRequest("{\"cell\":2}"));

        assertThat(done.state()).isEqualTo("FINISHED");
        assertThat(done.winnerId()).isEqualTo(alice);
        assertThat(done.scoreChallenger()).isEqualTo(1);
        assertThat(done.ratingDeltaChallenger()).isEqualTo(16);
        assertThat(done.ratingDeltaOpponent()).isEqualTo(-16);
        assertThat(done.myRating().rating()).isEqualTo(1016);
        assertThat(done.myRating().wins()).isEqualTo(1);
        assertThat(done.myRating().streak()).isEqualTo(1);
        GameRating bobRating = ratingStore.get(new GameRating.Key(bob, GameType.TICTACTOE));
        assertThat(bobRating.getRating()).isEqualTo(984);
        assertThat(bobRating.getLosses()).isEqualTo(1);

        List<Object> ev = published();
        List<DomainEvents.RealtimeFrame> frames = ev.stream().filter(DomainEvents.RealtimeFrame.class::isInstance).map(DomainEvents.RealtimeFrame.class::cast).toList();
        assertThat(frames).extracting(DomainEvents.RealtimeFrame::type).containsOnly("game.move");
        assertThat(frames).extracting(DomainEvents.RealtimeFrame::userId).containsExactlyInAnyOrder(alice, bob);
        JsonNode bobState = mapper.valueToTree(((ChallengeView) frames.stream().filter(f -> f.userId().equals(bob)).findFirst().orElseThrow().payload()).matchState());
        assertThat(bobState.get("finished").asBoolean()).isTrue();
        DomainEvents.PushRequested push = ev.stream().filter(DomainEvents.PushRequested.class::isInstance).map(DomainEvents.PushRequested.class::cast).findFirst().orElseThrow();
        assertThat(push.userId()).isEqualTo(bob);
        assertThat(push.type()).isEqualTo("game.finished");

        assertThatThrownBy(() -> service.move(bobAuth, v.id(), new MoveRequest("{\"cell\":5}"))).hasMessageContaining("isn't in progress");
        // finished matches are listed as recent results
        assertThat(service.mine(aliceAuth)).extracting(ChallengeView::state).containsExactly("FINISHED");
    }

    @Test
    void rpsViewMasksTheOtherPlayersPendingHand() throws Exception {
        ChallengeView v = service.create(aliceAuth, new CreateChallenge(bob, "RPS", 3));
        service.accept(bobAuth, v.id());
        ChallengeView afterAlice = service.move(aliceAuth, v.id(), new MoveRequest("{\"hand\":\"rock\"}"));
        assertThat(afterAlice.myTurn()).isFalse();
        ChallengeView bobView = service.get(bobAuth, v.id());
        assertThat(bobView.myTurn()).isTrue();
        JsonNode st = mapper.valueToTree(bobView.matchState());
        assertThat(st.get("picks").get("challenger").asText()).isEqualTo("HIDDEN");
        assertThat(mapper.valueToTree(afterAlice.matchState()).get("picks").get("challenger").asText()).isEqualTo("rock");
    }

    @Test
    void ticTacToeDrawSplitsNothingAndCountsDraws() {
        ChallengeView v = service.create(aliceAuth, new CreateChallenge(bob, "TICTACTOE", 1));
        service.accept(bobAuth, v.id());
        int[] cells = {0, 1, 2, 4, 3, 5, 7, 6, 8};
        ChallengeView done = null;
        for (int i = 0; i < cells.length; i++) {
            done = service.move(i % 2 == 0 ? aliceAuth : bobAuth, v.id(), new MoveRequest("{\"cell\":" + cells[i] + "}"));
        }
        assertThat(done.state()).isEqualTo("FINISHED");
        assertThat(done.winnerId()).isNull();
        assertThat(done.ratingDeltaChallenger()).isZero();
        assertThat(done.myRating().draws()).isEqualTo(1);
        assertThat(done.myRating().rating()).isEqualTo(1000);
    }

    @Test
    void retiredGamesCannotBeStarted() {
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateChallenge(bob, "QUIZ", 1))).isInstanceOf(ApiException.class).hasMessageContaining("retired");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateChallenge(bob, "blitz", 1))).hasMessageContaining("retired");
        assertThatThrownBy(() -> service.leaderboard(aliceAuth, "QUIZ")).hasMessageContaining("retired");
        verify(challenges, never()).save(any());
    }

    @Test
    void roomGamesCannotBeIssuedAsChallenges() {
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateChallenge(bob, "LUDO", 1))).isInstanceOf(ApiException.class).hasMessageContaining("played in a room");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateChallenge(bob, "CHESS", 1))).hasMessageContaining("played in a room");
        assertThatThrownBy(() -> service.create(aliceAuth, new CreateChallenge(bob, "SUDOKU", 1))).hasMessageContaining("played in a room");
        verify(challenges, never()).save(any());
    }

    @Test
    void challengeLevelIsTheHigherOfTheTwoPlayers() {
        GameRating strong = new GameRating(bob, GameType.RPS, t0);
        for (int i = 0; i < 12; i++) strong.apply(1.0, 1000, t0);
        ratingStore.put(new GameRating.Key(bob, GameType.RPS), strong);
        assertThat(service.create(aliceAuth, new CreateChallenge(bob, "RPS", 1)).level()).isEqualTo(3);
    }

    @Test
    void leaderboardIsContactsPlusSelfRankedByRating() {
        when(contacts.findContactUserIds(alice)).thenReturn(List.of(bob, carol));
        GameRating rb = new GameRating(bob, GameType.RPS, t0); rb.apply(1.0, 1000, t0);
        GameRating ra = new GameRating(alice, GameType.RPS, t0);
        when(ratings.findByGameAndUserIdInOrderByRatingDescWinsDesc(eq(GameType.RPS), any(), any(Pageable.class))).thenReturn(List.of(rb, ra));
        when(users.publicProfiles(anyList())).thenReturn(Map.of(
                bob, new PublicProfile(bob, "Bob", "", null, null),
                alice, new PublicProfile(alice, "Alice", "", null, null)));
        Leaderboard lb = service.leaderboard(aliceAuth, "RPS");
        assertThat(lb.game()).isEqualTo("RPS");
        assertThat(lb.entries()).extracting(LeaderboardEntry::rank).containsExactly(1, 2);
        assertThat(lb.entries().get(0).displayName()).isEqualTo("Bob");
        assertThat(lb.entries().get(1).me()).isTrue();
        assertThat(lb.mine().rank()).isEqualTo(2);
        ArgumentCaptor<Collection<UUID>> ids = ArgumentCaptor.forClass(Collection.class);
        verify(ratings).findByGameAndUserIdInOrderByRatingDescWinsDesc(eq(GameType.RPS), ids.capture(), any(Pageable.class));
        assertThat(ids.getValue()).containsExactlyInAnyOrder(alice, bob, carol);
    }

    @Test
    void ratingsOfReturnsDefaultsForUnplayedGames() {
        List<RatingView> mine = service.ratingsOf(alice);
        assertThat(mine).hasSize(GameType.values().length);
        assertThat(mine).allSatisfy(r -> assertThat(r.tier()).isEqualTo("Bronze"));
        assertThat(mine).allSatisfy(r -> { assertThat(r.rating()).isEqualTo(1000); assertThat(r.level()).isEqualTo(1); });
    }
}
