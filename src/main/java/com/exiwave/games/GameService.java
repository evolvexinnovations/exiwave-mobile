package com.exiwave.games;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.ContactRepository;
import com.exiwave.games.dto.GameDtos.*;
import com.exiwave.games.engine.GameEngine;
import com.exiwave.games.engine.Outcome;
import com.exiwave.games.engine.Side;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos.PublicProfile;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Games with competition: one user challenges a contact to a short head-to-head match; the server owns
 * the rules (engines), turn order, scoring and the ELO ratings. Realtime frames keep both players'
 * devices in sync; pushes wake an offline opponent for a new challenge / an accepted one / a result.
 */
@Service
public class GameService implements AccountDataEraser {
    static final Duration CHALLENGE_TTL = Duration.ofHours(24);
    static final Duration MATCH_TTL = Duration.ofDays(7);
    static final int MAX_PENDING_PER_USER = 20;
    static final int LEADERBOARD_SIZE = 50;

    private final GameRepositories.Challenges challenges;
    private final GameRepositories.Ratings ratings;
    private final Map<GameType, GameEngine> engines = new EnumMap<>(GameType.class);
    private final UserService users;
    private final DeviceRepository devices;
    private final ContactRepository contacts;
    private final CommunicationAuthorizationService authz;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    // Admin Console → ExiWave App (4 Dec): app-wide switches and game bans. Optional so tests building this by hand still work.
    private com.exiwave.appadmin.FeatureSwitches features;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setFeatureSwitches(com.exiwave.appadmin.FeatureSwitches features) { this.features = features; }
    private com.exiwave.appadmin.GameBans gameBans;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setGameBans(com.exiwave.appadmin.GameBans gameBans) { this.gameBans = gameBans; }

    public GameService(GameRepositories.Challenges challenges, GameRepositories.Ratings ratings, List<GameEngine> engines, UserService users,
                       DeviceRepository devices, ContactRepository contacts, CommunicationAuthorizationService authz,
                       ApplicationEventPublisher events, Clock clock) {
        this.challenges = challenges;
        this.ratings = ratings;
        engines.forEach(e -> this.engines.put(e.type(), e));
        this.users = users;
        this.devices = devices;
        this.contacts = contacts;
        this.authz = authz;
        this.events = events;
        this.clock = clock;
    }

    // ------------------------------------------------------------------ challenges

    @Transactional
    public ChallengeView create(AuthenticatedUser me, CreateChallenge req) {
        UUID opponent = req.opponentId();
        if (opponent.equals(me.userId())) throw ApiException.badRequest("You can't challenge yourself.");
        GameType game = GameType.parse(req.game());
        if (features != null) features.requireGame(game.name());
        if (gameBans != null) { gameBans.requireAllowed(me.userId()); if (gameBans.banned(opponent)) throw ApiException.forbidden("This person can't play games right now."); }
        if (game.isRoomGame()) throw ApiException.badRequest(game.name() + " is played in a room (POST /games/rooms), not as a 1v1 challenge.");
        int bestOf = req.bestOf() == null ? 1 : req.bestOf();
        if (bestOf != 1 && bestOf != 3 && bestOf != 5) throw ApiException.badRequest("bestOf must be 1, 3 or 5.");
        if (!users.existsActive(opponent)) throw ApiException.notFound("User");
        if (!authz.authorize(me.userId(), opponent, Channel.MESSAGE).authorized()) throw ApiException.forbidden("You can't challenge this person right now.");
        if (challenges.countPendingBy(me.userId()) >= MAX_PENDING_PER_USER) throw ApiException.badRequest("Too many open challenges.");
        Instant now = clock.instant();
        int level = Math.max(levelOf(me.userId(), game), levelOf(opponent, game));
        GameChallenge c = challenges.save(new GameChallenge(game, me.userId(), opponent, bestOf, level, now, now.plus(CHALLENGE_TTL)));
        frame(c, opponent, "game.challenge");
        events.publishEvent(new DomainEvents.PushRequested(opponent, null, "game.challenge", "game:" + c.getId() + ":new",
                pushData(c), false, false));
        return view(c, me.userId());
    }

    @Transactional
    public ChallengeView accept(AuthenticatedUser me, UUID id) {
        GameChallenge c = participant(me.userId(), id);
        if (!c.getOpponentId().equals(me.userId())) throw ApiException.forbidden("Only the challenged person can accept.");
        if (features != null) features.requireGame(c.getGame().name());
        if (gameBans != null) gameBans.requireAllowed(me.userId());
        if (c.getState() != ChallengeState.PENDING) throw ApiException.invalidState("This challenge is no longer open.");
        Instant now = clock.instant();
        if (c.isExpired(now)) { c.expire(); challenges.save(c); throw ApiException.invalidState("This challenge has expired."); }
        if (!authz.authorize(me.userId(), c.getChallengerId(), Channel.MESSAGE).authorized()) throw ApiException.forbidden("You can't play with this person right now.");
        c.accept(engine(c).initialState(c.getBestOf(), c.getLevel(), c.getId().getMostSignificantBits() ^ now.toEpochMilli()), now, now.plus(MATCH_TTL));
        challenges.save(c);
        frameBoth(c, "game.update");
        events.publishEvent(new DomainEvents.PushRequested(c.getChallengerId(), null, "game.accepted", "game:" + c.getId() + ":accepted",
                pushData(c), false, false));
        return view(c, me.userId());
    }

    @Transactional
    public ChallengeView decline(AuthenticatedUser me, UUID id) {
        GameChallenge c = participant(me.userId(), id);
        if (c.getState() != ChallengeState.PENDING) throw ApiException.invalidState("This challenge is no longer open.");
        c.decline();
        challenges.save(c);
        frameBoth(c, "game.update");
        return view(c, me.userId());
    }

    @Transactional
    public List<ChallengeView> mine(AuthenticatedUser me) {
        Instant now = clock.instant();
        List<GameChallenge> open = challenges.findMineInStates(me.userId(), List.of(ChallengeState.PENDING, ChallengeState.ACCEPTED), PageRequest.of(0, 100));
        List<ChallengeView> out = new ArrayList<>();
        for (GameChallenge c : open) {
            if (c.isExpired(now)) { c.expire(); challenges.save(c); continue; }
            out.add(view(c, me.userId()));
        }
        // Recent results so the list can show "you won / lost" cards.
        for (GameChallenge c : challenges.findMineInStates(me.userId(), List.of(ChallengeState.FINISHED), PageRequest.of(0, 20))) out.add(view(c, me.userId()));
        return out;
    }

    @Transactional
    public ChallengeView get(AuthenticatedUser me, UUID id) {
        GameChallenge c = participant(me.userId(), id);
        if (c.isExpired(clock.instant())) { c.expire(); challenges.save(c); }
        return view(c, me.userId());
    }

    @Transactional
    public ChallengeView move(AuthenticatedUser me, UUID id, MoveRequest req) {
        GameChallenge c = participant(me.userId(), id);
        if (c.getState() != ChallengeState.ACCEPTED) throw ApiException.invalidState("The match isn't in progress.");
        Side by = c.isChallenger(me.userId()) ? Side.CHALLENGER : Side.OPPONENT;
        GameEngine engine = engine(c);
        Outcome out = engine.apply(c.getMovesJson(), by, req.payload());
        c.updateState(out.stateJson(), out.scoreChallenger(), out.scoreOpponent());
        if (out.finished()) {
            Instant now = clock.instant();
            UUID winnerId = out.winner() == null ? null : out.winner() == Side.CHALLENGER ? c.getChallengerId() : c.getOpponentId();
            int[] deltas = settle(c, out.winner(), now);
            c.finish(winnerId, now, deltas[0], deltas[1]);
        }
        challenges.save(c);
        frameBoth(c, "game.move");
        if (out.finished()) {
            events.publishEvent(new DomainEvents.PushRequested(c.otherOf(me.userId()), null, "game.finished", "game:" + c.getId() + ":finished",
                    pushData(c), false, false));
        }
        return view(c, me.userId());
    }

    /** Updates both ratings for a finished match; returns {challengerDelta, opponentDelta}. */
    int[] settle(GameChallenge c, Side winner, Instant now) {
        GameRating ch = rating(c.getChallengerId(), c.getGame(), now);
        GameRating op = rating(c.getOpponentId(), c.getGame(), now);
        double chOutcome = winner == null ? 0.5 : winner == Side.CHALLENGER ? 1.0 : 0.0;
        int chBefore = ch.getRating(), opBefore = op.getRating();
        int dCh = ch.apply(chOutcome, opBefore, now);
        int dOp = op.apply(1.0 - chOutcome, chBefore, now);
        ratings.save(ch);
        ratings.save(op);
        return new int[]{dCh, dOp};
    }

    /** Pending challenges nobody answered in 24h become EXPIRED; both sides are told. */
    @Scheduled(fixedDelayString = "PT10M", initialDelayString = "PT1M")
    @Transactional
    public void expirePending() {
        for (GameChallenge c : challenges.findExpiredPending(clock.instant(), PageRequest.of(0, 200))) {
            c.expire();
            challenges.save(c);
            frameBoth(c, "game.update");
        }
    }

    // ------------------------------------------------------------------ ratings

    @Transactional(readOnly = true)
    public List<RatingView> ratingsOf(UUID userId) {
        Map<GameType, GameRating> have = new EnumMap<>(GameType.class);
        ratings.findByUserIdOrderByGameAsc(userId).forEach(r -> have.put(r.getGame(), r));
        List<RatingView> out = new ArrayList<>();
        Instant now = clock.instant();
        for (GameType g : GameType.values()) out.add(ratingView(have.getOrDefault(g, new GameRating(userId, g, now))));
        return out;
    }

    @Transactional(readOnly = true)
    public Leaderboard leaderboard(AuthenticatedUser me, String gameParam) {
        GameType game = GameType.parse(gameParam == null ? "TICTACTOE" : gameParam);
        Set<UUID> ids = new HashSet<>(contacts.findContactUserIds(me.userId()));
        ids.add(me.userId());
        List<GameRating> top = ratings.findByGameAndUserIdInOrderByRatingDescWinsDesc(game, ids, PageRequest.of(0, LEADERBOARD_SIZE));
        Map<UUID, PublicProfile> profiles = users.publicProfiles(top.stream().map(GameRating::getUserId).toList());
        List<LeaderboardEntry> entries = new ArrayList<>();
        LeaderboardEntry mine = null;
        int rank = 0;
        for (GameRating r : top) {
            PublicProfile p = profiles.get(r.getUserId());
            if (p == null) continue;
            rank++;
            LeaderboardEntry e = new LeaderboardEntry(rank, r.getUserId(), p.displayName(), p.avatarUpdatedAt(), r.getRating(), r.getWins(), r.getLosses(),
                    r.getStreak(), r.getLevel(), Tier.of(r.getRating()).label(), r.getUserId().equals(me.userId()));
            entries.add(e);
            if (e.me()) mine = e;
        }
        if (mine == null) {
            GameRating r = ratings.findById(new GameRating.Key(me.userId(), game)).orElseGet(() -> new GameRating(me.userId(), game, clock.instant()));
            mine = new LeaderboardEntry(0, me.userId(), "", null, r.getRating(), r.getWins(), r.getLosses(), r.getStreak(), r.getLevel(), Tier.of(r.getRating()).label(), true);
        }
        return new Leaderboard(game.name(), entries, mine);
    }

    // ------------------------------------------------------------------ lifecycle

    @Override public String domain() { return "games"; }

    @Override
    @Transactional
    public void eraseUserData(UUID userId) {
        challenges.deleteAllInvolving(userId);
        ratings.deleteByUserId(userId);
    }

    // ------------------------------------------------------------------ helpers

    private GameEngine engine(GameChallenge c) {
        GameEngine e = engines.get(c.getGame());
        if (e == null) throw ApiException.badRequest("Unknown game.");
        return e;
    }

    private GameRating rating(UUID userId, GameType game, Instant now) {
        return ratings.findById(new GameRating.Key(userId, game)).orElseGet(() -> new GameRating(userId, game, now));
    }

    private int levelOf(UUID userId, GameType game) {
        return ratings.findById(new GameRating.Key(userId, game)).map(GameRating::getLevel).orElse(1);
    }

    private GameChallenge participant(UUID userId, UUID id) {
        GameChallenge c = challenges.findById(id).orElseThrow(() -> ApiException.notFound("Challenge"));
        if (!c.isParticipant(userId)) throw ApiException.notFound("Challenge");
        return c;
    }

    private static Map<String, String> pushData(GameChallenge c) {
        return Map.of("challengeId", c.getId().toString(), "game", c.getGame().name(), "challengerId", c.getChallengerId().toString(),
                "opponentId", c.getOpponentId().toString(), "state", c.getState().name());
    }

    private void frameBoth(GameChallenge c, String type) {
        frame(c, c.getChallengerId(), type);
        frame(c, c.getOpponentId(), type);
    }

    /** One frame per active device of {@code userId}, carrying that user's (masked) view of the challenge. */
    private void frame(GameChallenge c, UUID userId, String type) {
        ChallengeView v = view(c, userId);
        devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(userId)
                .forEach(d -> events.publishEvent(new DomainEvents.RealtimeFrame(userId, d.getId(), type, v)));
    }

    ChallengeView view(GameChallenge c, UUID viewer) {
        Side side = c.isChallenger(viewer) ? Side.CHALLENGER : Side.OPPONENT;
        Object state = null;
        boolean myTurn = false;
        if (c.getMovesJson() != null && (c.getState() == ChallengeState.ACCEPTED || c.getState() == ChallengeState.FINISHED)) {
            GameEngine e = engine(c);
            state = e.view(c.getMovesJson(), side);
            myTurn = c.getState() == ChallengeState.ACCEPTED && e.canAct(c.getMovesJson(), side);
        } else if (c.getState() == ChallengeState.PENDING) {
            myTurn = c.getOpponentId().equals(viewer);
        }
        RatingView mine = c.getState() == ChallengeState.FINISHED
                ? ratings.findById(new GameRating.Key(viewer, c.getGame())).map(GameService::ratingView).orElse(null) : null;
        return new ChallengeView(c.getId(), c.getGame().name(), c.getChallengerId(), c.getOpponentId(), c.getState().name(), c.getBestOf(), c.getLevel(),
                c.getCreatedAt(), c.getExpiresAt(), c.getFinishedAt(), c.getWinnerId(), c.getScoreChallenger(), c.getScoreOpponent(),
                c.getRatingDeltaChallenger(), c.getRatingDeltaOpponent(), state, myTurn, mine);
    }

    public static RatingView ratingView(GameRating r) {
        return new RatingView(r.getUserId(), r.getGame().name(), r.getRating(), r.getWins(), r.getLosses(), r.getDraws(), r.getStreak(), r.getBestStreak(), r.getLevel(),
                Tier.of(r.getRating()).label());
    }
}
