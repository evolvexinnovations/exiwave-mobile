package com.exiwave.games.room;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.common.security.BotUsers;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.games.*;
import com.exiwave.games.dto.GameDtos.RatingView;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.dto.RoomDtos.*;
import com.exiwave.games.room.engine.BotDifficulty;
import com.exiwave.games.room.engine.BotPlayer;
import com.exiwave.games.room.engine.RoomEngine;
import com.exiwave.games.room.engine.RoomEngine.Result;
import com.exiwave.games.room.engine.RoomEngine.Seat;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos.PublicProfile;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.function.LongSupplier;
import java.util.stream.Collectors;

/**
 * Multiplayer rooms for Ludo (2–4), Chess (2) and Sudoku (1–4). A host opens a room and invites
 * contacts; players take seats, say they're ready, the host starts; from then on the engine owns the
 * match and this service only relays actions, timers and the final standings. Every change goes out as
 * a {@code game.room} realtime frame carrying each player's own (masked) {@link RoomView}.
 * <p>Rules enforced here: every invitee must be an ExiWave contact of the host and reachable per the MESSAGE policy
 * (playing with strangers is off: no public rooms, no matchmaking); at most {@value #MAX_OPEN_ROOMS_PER_HOST}
 * open rooms per host and {@value #MAX_INVITEES} invitees per room; a lobby idle for {@link #LOBBY_TTL} is abandoned;
 * a running room everyone left is abandoned; a match is settled exactly once (state check + optimistic
 * version on {@code game_room}), rating each player against the average of the others.
 * <p>Computer players ({@link BotUsers}) take seats like anyone else ({@code bot} flag on the seat); a room with a
 * bot — or with a single seat (a solo Sudoku) — is <em>casual</em>: no rating changes, and the ticker lets
 * {@link BotPlayer} act for each bot seat when its move is due. {@code POST /rooms/solo} skips the lobby altogether.
 */
@Service
public class RoomService implements AccountDataEraser {
    private static final Logger log = LoggerFactory.getLogger(RoomService.class);
    public static final String FRAME_TYPE = "game.room";
    static final Duration LOBBY_TTL = Duration.ofMinutes(10);
    static final int MAX_OPEN_ROOMS_PER_HOST = 3;
    static final int MAX_INVITEES = 6;
    static final int MAX_BOTS = 3;
    static final int PAGE_SIZE = 20;
    static final int RECENT = 10;
    static final String MATCHMAKING_RETIRED = "Playing with strangers is off — invite your ExiWave friends.";
    static final String CONTACTS_ONLY = "You can only invite your ExiWave contacts.";
    private static final List<RoomState> OPEN = List.of(RoomState.LOBBY, RoomState.PLAYING);
    private static final SecureRandom SEEDS = new SecureRandom();
    /** Match seed source; tests swap it for a fixed one so bot play replays exactly. */
    private LongSupplier seeds = SEEDS::nextLong;

    /** A room plus its seats and invites, loaded once per request. */
    record Ctx(GameRoom room, List<GameRoomPlayer> players, List<GameRoomInvite> invites) {
        Optional<GameRoomPlayer> player(UUID userId) { return players.stream().filter(p -> p.getUserId().equals(userId)).findFirst(); }
        Optional<GameRoomInvite> invite(UUID userId) { return invites.stream().filter(i -> i.getUserId().equals(userId)).findFirst(); }
        List<GameRoomPlayer> seated() { return players.stream().filter(p -> !p.hasLeft()).toList(); }
        List<GameRoomPlayer> seatedHumans() { return players.stream().filter(p -> !p.hasLeft() && !p.isBot()).toList(); }
        boolean casual() { return room.getMaxPlayers() < 2 || players.stream().anyMatch(GameRoomPlayer::isBot); }
        /**
         * Everyone to frame: humans still at the table (bots have no devices). Players who left are not framed any more,
         * so a match they walked out of never comes back into their "Continue playing" (tester round 23 Nov).
         */
        List<UUID> humanIds() { return players.stream().filter(p -> !p.isBot() && !p.hasLeft()).map(GameRoomPlayer::getUserId).toList(); }
        List<UUID> pendingInviteeIds() { return invites.stream().filter(GameRoomInvite::isPending).map(GameRoomInvite::getUserId).toList(); }
    }

    private final RoomRepositories.Rooms rooms;
    private final RoomRepositories.Players players;
    private final RoomRepositories.Invites invites;
    private final GameRepositories.Ratings ratings;
    private final GameRepositories.Challenges challenges;
    private final Map<GameType, RoomEngine> engines = new EnumMap<>(GameType.class);
    private final BotPlayer bots;
    private final UserService users;
    private final DeviceRepository devices;
    private final CommunicationAuthorizationService authz;
    private final RelationshipQuery relationships;
    private final RateLimiter rateLimiter;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    /** Rooms in PLAYING on this instance's watch; the ticker drives their timers. */
    private final Set<UUID> active = ConcurrentHashMap.newKeySet();

    // Admin Console → ExiWave App (4 Dec): app-wide switches and game bans. Optional so tests building this by hand still work.
    private com.exiwave.appadmin.FeatureSwitches features;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setFeatureSwitches(com.exiwave.appadmin.FeatureSwitches features) { this.features = features; }
    private com.exiwave.appadmin.GameBans gameBans;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setGameBans(com.exiwave.appadmin.GameBans gameBans) { this.gameBans = gameBans; }

    public RoomService(RoomRepositories.Rooms rooms, RoomRepositories.Players players, RoomRepositories.Invites invites,
                       GameRepositories.Ratings ratings, GameRepositories.Challenges challenges, List<RoomEngine> engines, BotPlayer bots,
                       UserService users, DeviceRepository devices, CommunicationAuthorizationService authz, RelationshipQuery relationships,
                       RateLimiter rateLimiter, ApplicationEventPublisher events, Clock clock) {
        this.rooms = rooms; this.players = players; this.invites = invites; this.ratings = ratings; this.challenges = challenges;
        engines.forEach(e -> this.engines.put(e.type(), e));
        this.bots = bots;
        this.users = users; this.devices = devices; this.authz = authz; this.relationships = relationships; this.rateLimiter = rateLimiter;
        this.events = events; this.clock = clock;
    }

    /** 410 for the retired public queue. */
    /** Feature switches (all games / this game) and an admin's game ban. */
    private void allowed(UUID userId, GameType game) {
        if (features != null) features.requireGame(game.name());
        if (gameBans != null) gameBans.requireAllowed(userId);
    }

    public static ApiException matchmakingRetired() { return new ApiException(ErrorCode.GONE, MATCHMAKING_RETIRED); }

    // ------------------------------------------------------------------ lobby

    @Transactional
    public RoomView create(AuthenticatedUser me, CreateRoom req) {
        GameType game = roomGame(req.game());
        allowed(me.userId(), game);
        RoomMode mode = RoomMode.parse(game, req.mode());
        RoomVisibility visibility = RoomVisibility.parse(req.visibility());
        int limit = maxFor(game);
        int max = req.maxPlayers() == null ? limit : req.maxPlayers();
        if (game == GameType.CHESS && max != 2) throw ApiException.badRequest("CHESS is for 2 players.");
        if (max < 2 || max > limit) throw ApiException.badRequest(game.name() + " rooms take 2 to " + limit + " players.");
        int min = 2;
        if (mode == RoomMode.TEAM) { max = 4; min = 4; }
        int botCount = req.bots() == null ? 0 : req.bots();
        boolean fill = Boolean.TRUE.equals(req.fillWithBots());
        if (botCount < 0 || botCount > MAX_BOTS) throw ApiException.badRequest("A room takes 0 to " + MAX_BOTS + " computer players.");
        BotDifficulty difficulty = game == GameType.SUDOKU || botCount > 0 || fill || req.difficulty() != null ? BotDifficulty.parse(req.difficulty(), BotDifficulty.NORMAL) : null;
        List<UUID> invitees = distinctOthers(req.invitees(), me.userId());
        if (invitees.size() > MAX_INVITEES) throw ApiException.badRequest("You can invite at most " + MAX_INVITEES + " people.");
        if (invitees.size() + botCount > max - 1) throw ApiException.badRequest(game == GameType.CHESS ? "CHESS is for 2 players." : "More invitees than free seats.");
        if (rooms.countByHostIdAndStateIn(me.userId(), OPEN) >= MAX_OPEN_ROOMS_PER_HOST) throw ApiException.badRequest("You already have " + MAX_OPEN_ROOMS_PER_HOST + " open rooms.");
        checkInvitees(me.userId(), invitees);
        Instant now = clock.instant();
        GameRoom room = new GameRoom(game, mode, visibility, me.userId(), min, max, null, now, now.plus(LOBBY_TTL));
        room.setBots(difficulty, fill);
        room = rooms.save(room);
        Ctx ctx = new Ctx(room, new ArrayList<>(), new ArrayList<>());
        ctx.players.add(players.save(new GameRoomPlayer(room.getId(), me.userId(), 0, teamFor(mode, 0), false, now)));
        seatBots(ctx, botCount, now);
        addInvites(ctx, invitees, now, "invited");
        return view(ctx, me.userId());
    }

    /**
     * A match started at once, no lobby: a PRIVATE room with me on seat 0 (host) and {@code bots} computer
     * players. Ludo TEAM always takes three so I get a bot partner (seat 2) against two bots; Chess always one
     * (I play white); Sudoku takes none for a solo puzzle or 1–3 to race the computer.
     */
    @Transactional
    public RoomView solo(AuthenticatedUser me, SoloRequest req) {
        GameType game = roomGame(req.game());
        allowed(me.userId(), game);
        RoomMode mode = RoomMode.parse(game, req.mode());
        int botCount = switch (game) {
            case CHESS -> 1;
            case SUDOKU -> req.bots() == null ? 0 : req.bots();
            default -> mode == RoomMode.TEAM ? 3 : req.bots() == null ? 1 : req.bots();
        };
        int minBots = game == GameType.SUDOKU ? 0 : 1;
        if (botCount < minBots || botCount > MAX_BOTS) throw ApiException.badRequest("Play against " + minBots + " to " + MAX_BOTS + " computer players.");
        BotDifficulty difficulty = BotDifficulty.parse(req.difficulty(), BotDifficulty.NORMAL);
        if (rooms.countByHostIdAndStateIn(me.userId(), OPEN) >= MAX_OPEN_ROOMS_PER_HOST) throw ApiException.badRequest("You already have " + MAX_OPEN_ROOMS_PER_HOST + " open rooms.");
        Instant now = clock.instant();
        int seats = botCount + 1;
        GameRoom room = new GameRoom(game, mode, RoomVisibility.PRIVATE, me.userId(), seats, seats, null, now, now.plus(LOBBY_TTL));
        room.setBots(difficulty, false);
        room = rooms.save(room);
        Ctx ctx = new Ctx(room, new ArrayList<>(), new ArrayList<>());
        ctx.players.add(players.save(new GameRoomPlayer(room.getId(), me.userId(), 0, teamFor(mode, 0), true, now)));
        seatBots(ctx, botCount, now);
        startNow(ctx, now);
        return view(ctx, me.userId());
    }

    /** Seats {@code n} computer players on the highest free seats (so invited friends keep the low ones), ready at once. */
    private void seatBots(Ctx ctx, int n, Instant now) {
        if (n <= 0) return;
        Deque<UUID> pool = new ArrayDeque<>();
        for (BotUsers.Bot b : BotUsers.ALL) if (ctx.player(b.id()).isEmpty()) pool.add(b.id());
        Set<Integer> taken = ctx.seated().stream().map(GameRoomPlayer::getSeat).collect(Collectors.toSet());
        for (int seat = ctx.room.getMaxPlayers() - 1; seat >= 0 && n > 0 && !pool.isEmpty(); seat--) {
            if (taken.contains(seat)) continue;
            ctx.players.add(players.save(new GameRoomPlayer(ctx.room.getId(), pool.poll(), seat, teamFor(ctx.room.getMode(), seat), true, true, now)));
            n--;
        }
    }

    /** Host adds invitees to an open lobby. */
    @Transactional
    public RoomView invite(AuthenticatedUser me, UUID roomId, InviteRequest req) {
        Ctx ctx = openLobby(roomId);
        if (!ctx.room.isHost(me.userId())) throw ApiException.forbidden("Only the host can invite.");
        List<UUID> invitees = distinctOthers(req.userIds(), me.userId()).stream()
                .filter(u -> ctx.player(u).map(GameRoomPlayer::hasLeft).orElse(true))
                .filter(u -> ctx.invite(u).map(i -> !i.isPending()).orElse(true)).toList();
        long pending = ctx.invites.stream().filter(GameRoomInvite::isPending).count();
        if (pending + invitees.size() > MAX_INVITEES) throw ApiException.badRequest("You can invite at most " + MAX_INVITEES + " people.");
        checkInvitees(me.userId(), invitees);
        Instant now = clock.instant();
        ctx.room.touch(now.plus(LOBBY_TTL));
        rooms.save(ctx.room);
        addInvites(ctx, invitees, now, "invited");
        return view(ctx, me.userId());
    }

    @Transactional
    public RoomView join(AuthenticatedUser me, UUID roomId) {
        Ctx ctx = openLobby(roomId);
        GameRoom room = ctx.room;
        allowed(me.userId(), room.getGame());
        Optional<GameRoomPlayer> existing = ctx.player(me.userId());
        if (existing.isPresent() && !existing.get().hasLeft()) return view(ctx, me.userId());
        Optional<GameRoomInvite> invite = ctx.invite(me.userId());
        boolean invited = invite.map(GameRoomInvite::isPending).orElse(false);
        if (!invited) throw ApiException.forbidden("You weren't invited to this room.");
        if (invited && !authz.authorize(me.userId(), room.getHostId(), Channel.MESSAGE).authorized()) throw ApiException.forbidden("You can't play with this person right now.");
        if (ctx.seated().size() >= room.getMaxPlayers()) throw ApiException.invalidState("This room is full.");
        Instant now = clock.instant();
        int seat = freeSeat(ctx);
        GameRoomPlayer p = existing.orElseGet(() -> new GameRoomPlayer(room.getId(), me.userId(), seat, teamFor(room.getMode(), seat), false, now));
        if (existing.isPresent()) p.rejoin(seat, teamFor(room.getMode(), seat), now); else ctx.players.add(p);
        players.save(p);
        invite.ifPresent(i -> { i.setState(InviteState.ACCEPTED); invites.save(i); });
        room.touch(now.plus(LOBBY_TTL));
        rooms.save(room);
        frame(ctx, "joined", ctx.humanIds());
        return view(ctx, me.userId());
    }

    @Transactional
    public RoomView decline(AuthenticatedUser me, UUID roomId) {
        Ctx ctx = load(roomId);
        GameRoomInvite i = ctx.invite(me.userId()).filter(GameRoomInvite::isPending).orElseThrow(() -> ApiException.invalidState("No open invite for this room."));
        i.setState(InviteState.DECLINED);
        invites.save(i);
        frame(ctx, "left", ctx.humanIds());
        return view(ctx, me.userId());
    }

    @Transactional
    public RoomView ready(AuthenticatedUser me, UUID roomId, boolean ready) {
        Ctx ctx = openLobby(roomId);
        GameRoomPlayer p = seatedPlayer(ctx, me.userId());
        p.setReady(ready);
        players.save(p);
        ctx.room.touch(clock.instant().plus(LOBBY_TTL));
        rooms.save(ctx.room);
        // Tester round 23 Nov: the game starts by itself once everyone needed is ready (host included) and nobody is still invited.
        if (ready && readyToAutoStart(ctx)) startNow(ctx, clock.instant());
        else frame(ctx, "ready", ctx.humanIds());
        return view(ctx, me.userId());
    }

    /** Every seated player (host too) is ready, enough seats are taken (or bots fill them) and no invite is still open. */
    boolean readyToAutoStart(Ctx ctx) {
        List<GameRoomPlayer> seated = ctx.seated();
        if (seated.isEmpty() || !seated.stream().allMatch(GameRoomPlayer::isReady)) return false;
        if (seated.size() < ctx.room.getMinPlayers() && !ctx.room.isFillWithBots()) return false;
        Set<UUID> seatedIds = seated.stream().map(GameRoomPlayer::getUserId).collect(Collectors.toSet());
        if (ctx.invites.stream().anyMatch(i -> i.isPending() && !seatedIds.contains(i.getUserId()))) return false;
        return startBlocker(ctx) == null;
    }

    /**
     * Ludo lobby colour pick (tester round 23 Nov): the colour IS the seat (0 red, 1 green, 2 yellow, 3 blue — the board
     * corners). A colour someone else holds can't be taken (409); the unique (room, seat) index backs this up under races.
     */
    @Transactional
    public RoomView color(AuthenticatedUser me, UUID roomId, int seat) {
        Ctx ctx = openLobby(roomId);
        if (ctx.room.getGame() != GameType.LUDO) throw ApiException.badRequest("Only Ludo has colours to pick.");
        if (seat < 0 || seat > 3) throw ApiException.badRequest("Pick one of the four colours.");
        GameRoomPlayer p = seatedPlayer(ctx, me.userId());
        if (p.getSeat() == seat) return view(ctx, me.userId());
        if (ctx.seated().stream().anyMatch(o -> o.getSeat() == seat)) throw ApiException.invalidState("That colour is already taken.");
        p.moveSeat(seat, teamFor(ctx.room.getMode(), seat));
        players.save(p);
        ctx.room.touch(clock.instant().plus(LOBBY_TTL));
        rooms.save(ctx.room);
        frame(ctx, "state", ctx.humanIds());
        return view(ctx, me.userId());
    }

    @Transactional
    public RoomView start(AuthenticatedUser me, UUID roomId) {
        Ctx ctx = openLobby(roomId);
        if (!ctx.room.isHost(me.userId())) throw ApiException.forbidden("Only the host can start the match.");
        String blocker = startBlocker(ctx);
        if (blocker != null) throw ApiException.invalidState(blocker);
        startNow(ctx, clock.instant());
        return view(ctx, me.userId());
    }

    private void startNow(Ctx ctx, Instant now) {
        GameRoom room = ctx.room;
        if (room.isFillWithBots()) seatBots(ctx, room.getMaxPlayers() - ctx.seated().size(), now);
        List<Seat> seats = ctx.seated().stream().sorted(Comparator.comparingInt(GameRoomPlayer::getSeat))
                .map(p -> new Seat(p.getSeat(), p.getUserId(), p.getTeam())).toList();
        String mode = room.getGame() == GameType.SUDOKU && room.getDifficulty() != null ? room.getDifficulty().name() : room.getMode().name();
        String state = engine(room).init(seats, mode, seeds.getAsLong(), now);
        room.start(state, now);
        rooms.save(room);
        active.add(room.getId());
        frame(ctx, "started", ctx.humanIds());
    }

    /** Why the host can't start yet, or null when they can (enough seats taken — or bots to fill them — and every guest ready). */
    String startBlocker(Ctx ctx) {
        List<GameRoomPlayer> seated = ctx.seated();
        if (seated.size() < ctx.room.getMinPlayers() && !ctx.room.isFillWithBots()) return "Waiting for at least " + ctx.room.getMinPlayers() + " players.";
        if (seated.stream().anyMatch(p -> !p.isReady() && !p.getUserId().equals(ctx.room.getHostId()))) return "Not everyone is ready.";
        return null;
    }

    @Transactional
    public RoomView leave(AuthenticatedUser me, UUID roomId) {
        Ctx ctx = load(roomId);
        GameRoom room = ctx.room;
        GameRoomPlayer p = ctx.player(me.userId()).orElseThrow(() -> ApiException.forbidden("You're not in this room."));
        Instant now = clock.instant();
        switch (room.getState()) {
            case LOBBY -> {
                if (p.hasLeft()) return view(ctx, me.userId());
                players.delete(p);
                ctx.players.remove(p);
                if (ctx.seatedHumans().isEmpty()) {
                    abandon(ctx, now);
                } else {
                    if (room.isHost(me.userId())) room.transferHost(ctx.seatedHumans().get(0).getUserId());
                    room.touch(now.plus(LOBBY_TTL));
                    rooms.save(room);
                    List<UUID> to = new ArrayList<>(ctx.humanIds());
                    to.add(me.userId());
                    frame(ctx, "left", to);
                }
            }
            case PLAYING -> {
                if (p.hasLeft()) return view(ctx, me.userId());
                p.leave(now);
                players.save(p);
                String next = engine(room).leave(room.getStateJson(), p.getSeat(), now);
                room.updateState(next);
                if (ctx.seatedHumans().isEmpty()) {
                    abandon(ctx, now);               // bots don't play on by themselves
                } else if (!settleIfFinished(ctx, now)) {
                    rooms.save(room);
                    frame(ctx, "left", ctx.humanIds());
                }
            }
            default -> { }
        }
        return view(ctx, me.userId());
    }

    // ------------------------------------------------------------------ play

    @Transactional
    public RoomView action(AuthenticatedUser me, UUID roomId, ActionRequest req) {
        Ctx ctx = load(roomId);
        GameRoom room = ctx.room;
        if (room.getState() != RoomState.PLAYING) throw ApiException.invalidState("The match isn't in progress.");
        GameRoomPlayer p = seatedPlayer(ctx, me.userId());
        JsonNode nonceNode = Json.read(req.payload()).get("nonce");
        String nonce = nonceNode == null || nonceNode.isNull() ? null : nonceNode.asText();
        if (nonce != null && nonce.length() > 64) throw ApiException.badRequest("nonce too long.");
        if (nonce != null && nonce.equals(p.getLastNonce())) return view(ctx, me.userId());   // retried request: already applied
        Instant now = clock.instant();
        String before = room.getStateJson();
        String next = engine(room).apply(before, p.getSeat(), req.payload(), now);
        if (nonce != null) { p.setLastNonce(nonce); players.save(p); }
        if (!next.equals(before)) {
            room.updateState(next);
            if (!settleIfFinished(ctx, now)) {
                rooms.save(room);
                frame(ctx, "state", ctx.humanIds());
            }
        }
        return view(ctx, me.userId());
    }

    /**
     * One timer step for a PLAYING room: engine timers first, then every computer player whose move is
     * due acts through the same {@code engine.apply} path as a human. Returns whether the room is still
     * playing (the ticker drops it otherwise).
     */
    @Transactional
    public boolean tick(UUID roomId, Instant now) {
        Optional<GameRoom> found = rooms.findById(roomId);
        if (found.isEmpty() || found.get().getState() != RoomState.PLAYING) return false;
        GameRoom room = found.get();
        String before = room.getStateJson();
        String next = engine(room).tick(before, now);
        Ctx ctx = null;
        if (room.getDifficulty() != null) {
            ctx = new Ctx(room, new ArrayList<>(players.findByIdRoomIdOrderBySeatAsc(roomId)), new ArrayList<>(invites.findByIdRoomId(roomId)));
            next = botMoves(ctx, next, now);
        }
        if (next.equals(before)) return true;
        room.updateState(next);
        if (ctx == null) ctx = new Ctx(room, new ArrayList<>(players.findByIdRoomIdOrderBySeatAsc(roomId)), new ArrayList<>(invites.findByIdRoomId(roomId)));
        if (!settleIfFinished(ctx, now)) {
            rooms.save(room);
            frame(ctx, "state", ctx.humanIds());
            return true;
        }
        return false;
    }

    /** Lets each bot at the table act once if its planned move is due by {@code now}. */
    private String botMoves(Ctx ctx, String state, Instant now) {
        GameRoom room = ctx.room;
        for (GameRoomPlayer p : ctx.players) {
            if (!p.isBot() || p.hasLeft()) continue;
            if (engine(room).result(state).isPresent()) break;
            Optional<BotPlayer.Move> move = bots.plan(room.getGame(), state, p.getSeat(), room.getDifficulty(), now);
            if (move.isEmpty() || move.get().payload() == null || now.isBefore(move.get().dueAt())) continue;
            try {
                state = engine(room).apply(state, p.getSeat(), move.get().payload(), now);
            } catch (ApiException e) {
                log.warn("game room {}: bot on seat {} could not act: {}", room.getId(), p.getSeat(), e.getMessage());
            }
        }
        return state;
    }

    /**
     * Settles the match if the engine reports a result: ranks, scores and rating deltas per player,
     * ELO against the average of the others (K per game), exactly once ({@link GameRoom#finish} refuses
     * a second settlement and the optimistic version rejects a concurrent one). A casual room (a bot at
     * the table) records ranks and scores but leaves every rating untouched (deltas 0).
     */
    boolean settleIfFinished(Ctx ctx, Instant now) {
        GameRoom room = ctx.room;
        Optional<Result> result = engine(room).result(room.getStateJson());
        if (result.isEmpty()) return false;
        room.finish(now);
        Result r = result.get();
        boolean casual = ctx.casual();
        Map<Integer, GameRoomPlayer> bySeat = ctx.players.stream().collect(Collectors.toMap(GameRoomPlayer::getSeat, Function.identity(), (a, b) -> a));
        Map<Integer, GameRating> rating = new LinkedHashMap<>();
        Map<Integer, Integer> before = new LinkedHashMap<>();
        int n = ctx.players.size();
        Map<Integer, Integer> ranks = new LinkedHashMap<>();
        for (int seat : bySeat.keySet()) ranks.put(seat, r.ranks().getOrDefault(seat, n));
        Map<Integer, Integer> deltas = new LinkedHashMap<>();
        if (!casual) {
            for (GameRoomPlayer p : ctx.players) {
                GameRating g = ratings.findById(new GameRating.Key(p.getUserId(), room.getGame())).orElseGet(() -> new GameRating(p.getUserId(), room.getGame(), now));
                rating.put(p.getSeat(), g);
                before.put(p.getSeat(), g.getRating());
            }
            deltas = MultiplayerElo.deltas(MultiplayerElo.kFor(room.getGame()), before, ranks);
        }
        for (GameRoomPlayer p : ctx.players) {
            int rank = ranks.get(p.getSeat());
            int delta = deltas.getOrDefault(p.getSeat(), 0);
            if (!casual) {
                GameRating g = rating.get(p.getSeat());
                boolean tied = ranks.values().stream().distinct().count() <= 1 && ranks.size() > 1;
                g.record(delta, tied ? 0.5 : rank == 1 ? 1.0 : 0.0, now);
                ratings.save(g);
            }
            p.result(rank, r.scores().getOrDefault(p.getSeat(), 0), delta);
            players.save(p);
        }
        rooms.save(room);
        active.remove(room.getId());
        frame(ctx, "finished", ctx.humanIds());
        Map<String, String> data = Map.of("roomId", room.getId().toString(), "game", room.getGame().name(),
                "winnerId", bySeat.get(r.winnerSeat()) == null ? "" : bySeat.get(r.winnerSeat()).getUserId().toString());
        for (UUID u : ctx.humanIds()) {
            events.publishEvent(new DomainEvents.PushRequested(u, null, "game.room.finished", "room:" + room.getId() + ":finished", data, false, false));
        }
        return true;
    }

    @Transactional
    public RoomView rematch(AuthenticatedUser me, UUID roomId) {
        Ctx src = load(roomId);
        if (src.room.getState() != RoomState.FINISHED) throw ApiException.invalidState("Only a finished match can be replayed.");
        allowed(me.userId(), src.room.getGame());
        if (src.player(me.userId()).isEmpty()) throw ApiException.forbidden("You're not in this room.");
        Optional<GameRoom> existing = rooms.findFirstByRematchOfOrderByCreatedAtAsc(roomId);
        if (existing.isPresent()) return view(load(existing.get().getId()), me.userId());
        Instant now = clock.instant();
        GameRoom s = src.room;
        if (s.getGame().isRetired()) throw ApiException.badRequest("This game has been retired.");
        GameRoom room = new GameRoom(s.getGame(), s.getMode(), RoomVisibility.PRIVATE, me.userId(), s.getMinPlayers(), s.getMaxPlayers(), roomId, now, now.plus(LOBBY_TTL));
        room.setBots(s.getDifficulty(), s.isFillWithBots());
        room = rooms.save(room);
        Ctx ctx = new Ctx(room, new ArrayList<>(), new ArrayList<>());
        int botCount = (int) src.players.stream().filter(GameRoomPlayer::isBot).count();
        boolean solo = botCount > 0 && src.humanIds().size() == 1;
        ctx.players.add(players.save(new GameRoomPlayer(room.getId(), me.userId(), 0, teamFor(room.getMode(), 0), solo, now)));
        seatBots(ctx, botCount, now);
        List<UUID> others = src.humanIds().stream().filter(u -> !u.equals(me.userId()))
                .filter(users::existsActive)
                .filter(u -> relationships.isContact(me.userId(), u))
                .filter(u -> authz.authorize(me.userId(), u, Channel.MESSAGE).authorized()).toList();
        addInvites(ctx, others, now, "rematch");
        if (solo) startNow(ctx, now);            // a rematch against the computer needs no lobby
        return view(ctx, me.userId());
    }

    // ------------------------------------------------------------------ reads

    @Transactional
    public RoomView get(AuthenticatedUser me, UUID roomId) {
        Ctx ctx = load(roomId);
        boolean member = ctx.player(me.userId()).isPresent() || ctx.invite(me.userId()).isPresent();
        if (!member) throw ApiException.forbidden("You're not in this room.");
        return view(ctx, me.userId());
    }

    @Transactional(readOnly = true)
    public List<RoomSummary> list(AuthenticatedUser me, String state, int page) {
        boolean finished = "finished".equalsIgnoreCase(state);
        PageRequest pr = PageRequest.of(Math.max(0, page), PAGE_SIZE);
        List<GameRoom> found = finished ? rooms.findFinishedOf(me.userId(), pr) : rooms.findMineInStates(me.userId(), OPEN, pr);
        if (found.isEmpty()) return List.of();
        Map<UUID, List<GameRoomPlayer>> byRoom = players.findByIdRoomIdIn(found.stream().map(GameRoom::getId).toList()).stream()
                .collect(Collectors.groupingBy(GameRoomPlayer::getRoomId));
        List<RoomSummary> out = new ArrayList<>();
        for (GameRoom r : found) {
            List<GameRoomPlayer> ps = byRoom.getOrDefault(r.getId(), List.of()).stream().sorted(Comparator.comparingInt(GameRoomPlayer::getSeat)).toList();
            GameRoomPlayer mine = ps.stream().filter(p -> p.getUserId().equals(me.userId())).findFirst().orElse(null);
            // A match I walked out of is gone from my lists (Continue playing / My games); it stays in my rating history.
            if (mine != null && mine.hasLeft()) continue;
            out.add(new RoomSummary(r.getId(), r.getGame().name(), r.getMode().name(), r.getVisibility().name(), r.getHostId(), r.getState().name(),
                    (int) ps.stream().filter(p -> !p.hasLeft()).count(), r.getMaxPlayers(), r.getCreatedAt(), r.getStartedAt(), r.getFinishedAt(),
                    ps.stream().map(GameRoomPlayer::getUserId).toList(),
                    mine == null ? null : mine.getResultRank(), mine == null ? null : mine.getScore(), mine == null ? null : mine.getRatingDelta(),
                    r.getMaxPlayers() < 2 || ps.stream().anyMatch(GameRoomPlayer::isBot), r.getDifficulty() == null ? null : r.getDifficulty().name()));
        }
        return out;
    }

    @Transactional(readOnly = true)
    public RivalryView rivalry(UUID userId) {
        List<RecentResult> all = history(userId);
        int wins = 0, losses = 0, draws = 0;
        Map<String, Integer> perGame = new HashMap<>();
        for (RecentResult r : all) {
            switch (r.outcome()) { case "won" -> wins++; case "lost" -> losses++; default -> draws++; }
            perGame.merge(r.game(), 1, Integer::sum);
        }
        String most = perGame.entrySet().stream().max(Map.Entry.<String, Integer>comparingByValue().thenComparing(Map.Entry.comparingByKey(Comparator.reverseOrder())))
                .map(Map.Entry::getKey).orElse(null);
        return new RivalryView(userId, wins, losses, draws, most, all.stream().limit(RECENT).toList());
    }

    @Transactional(readOnly = true)
    public ProfileView profile(UUID userId) {
        if (BotUsers.isBot(userId)) throw ApiException.notFound("User");
        PublicProfile p = users.publicProfiles(List.of(userId)).get(userId);
        if (p == null) throw ApiException.notFound("User");
        Instant now = clock.instant();
        Map<GameType, GameRating> have = new EnumMap<>(GameType.class);
        ratings.findByUserIdOrderByGameAsc(userId).forEach(r -> have.put(r.getGame(), r));
        List<RatingView> views = new ArrayList<>();
        int played = 0, wins = 0, losses = 0, best = GameRating.START_RATING;
        for (GameType g : GameType.values()) {
            GameRating r = have.getOrDefault(g, new GameRating(userId, g, now));
            views.add(GameService.ratingView(r));
            played += r.getGames(); wins += r.getWins(); losses += r.getLosses(); best = Math.max(best, r.getRating());
        }
        double winRate = played == 0 ? 0.0 : Math.round(1000.0 * wins / played) / 1000.0;
        return new ProfileView(userId, p.displayName(), p.avatarUpdatedAt(), played, wins, losses, winRate, Tier.of(best).label(), views,
                history(userId).stream().limit(RECENT).toList());
    }

    /** Finished rooms and challenges of a user, newest first. */
    private List<RecentResult> history(UUID userId) {
        List<RecentResult> out = new ArrayList<>();
        List<GameRoom> finished = rooms.findFinishedOf(userId, PageRequest.of(0, 50));
        if (!finished.isEmpty()) {
            Map<UUID, List<GameRoomPlayer>> byRoom = players.findByIdRoomIdIn(finished.stream().map(GameRoom::getId).toList()).stream()
                    .collect(Collectors.groupingBy(GameRoomPlayer::getRoomId));
            for (GameRoom r : finished) {
                List<GameRoomPlayer> ps = byRoom.getOrDefault(r.getId(), List.of());
                GameRoomPlayer p = ps.stream().filter(x -> x.getUserId().equals(userId)).findFirst().orElse(null);
                boolean drawn = ps.size() > 1 && ps.stream().allMatch(x -> x.getResultRank() != null && x.getResultRank() == 1);
                String outcome = p == null || p.getResultRank() == null ? "lost" : drawn ? "draw" : p.getResultRank() == 1 ? "won" : "lost";
                out.add(new RecentResult(r.getId(), null, r.getGame().name(), outcome, r.getFinishedAt(), ps.stream().anyMatch(GameRoomPlayer::isBot)));
            }
        }
        for (GameChallenge c : challenges.findMineInStates(userId, List.of(ChallengeState.FINISHED), PageRequest.of(0, 50))) {
            String outcome = c.getWinnerId() == null ? "draw" : c.getWinnerId().equals(userId) ? "won" : "lost";
            out.add(new RecentResult(null, c.getId(), c.getGame().name(), outcome, c.getFinishedAt(), false));
        }
        out.sort(Comparator.comparing(RecentResult::finishedAt, Comparator.nullsLast(Comparator.reverseOrder())));
        return out;
    }

    // ------------------------------------------------------------------ housekeeping

    /** Ids of PLAYING rooms (startup refill for the ticker). */
    @Transactional(readOnly = true)
    public Set<UUID> loadActive() {
        active.addAll(rooms.findIdsByState(RoomState.PLAYING));
        return active;
    }

    public Set<UUID> activeRooms() { return active; }

    void seedSource(LongSupplier seeds) { this.seeds = seeds; }

    /** Lobbies idle for {@link #LOBBY_TTL} are abandoned; players and pending invitees are told. */
    @Transactional
    public int expireLobbies() {
        Instant now = clock.instant();
        int n = 0;
        for (GameRoom r : rooms.findExpiredLobbies(now, PageRequest.of(0, 100))) {
            abandon(load(r.getId()), now);
            n++;
        }
        return n;
    }

    private void abandon(Ctx ctx, Instant now) {
        ctx.room.abandon(now);
        rooms.save(ctx.room);
        active.remove(ctx.room.getId());
        // everyone, leavers included: "abandoned" only ever takes the room OFF a list (all of the leaver's devices too)
        List<UUID> to = new ArrayList<>(ctx.players.stream().filter(p -> !p.isBot()).map(GameRoomPlayer::getUserId).toList());
        for (GameRoomInvite i : ctx.invites) {
            if (i.isPending()) { i.setState(InviteState.EXPIRED); invites.save(i); }
            to.add(i.getUserId());
        }
        frame(ctx, "abandoned", to);
    }

    @Override public String domain() { return "game-rooms"; }

    @Override
    @Transactional
    public void eraseUserData(UUID userId) {
        invites.deleteByUser(userId);
        players.deleteByUser(userId);
        rooms.deleteHostedBy(userId);
    }

    // ------------------------------------------------------------------ helpers

    private Ctx load(UUID roomId) {
        GameRoom room = rooms.findById(roomId).orElseThrow(() -> ApiException.notFound("Room"));
        Ctx ctx = new Ctx(room, new ArrayList<>(players.findByIdRoomIdOrderBySeatAsc(roomId)), new ArrayList<>(invites.findByIdRoomId(roomId)));
        if (room.isLobbyExpired(clock.instant())) abandon(ctx, clock.instant());
        return ctx;
    }

    private Ctx openLobby(UUID roomId) {
        Ctx ctx = load(roomId);
        if (ctx.room.getState() != RoomState.LOBBY) throw ApiException.invalidState("This room is no longer open.");
        return ctx;
    }

    private static GameRoomPlayer seatedPlayer(Ctx ctx, UUID userId) {
        return ctx.player(userId).filter(p -> !p.hasLeft()).orElseThrow(() -> ApiException.forbidden("You're not in this room."));
    }

    /** Invitees must exist, be ExiWave contacts of the inviter and be reachable under the MESSAGE policy. */
    private void checkInvitees(UUID inviter, List<UUID> invitees) {
        if (invitees.isEmpty()) return;
        for (UUID u : invitees) {
            if (!users.existsActive(u)) throw ApiException.notFound("User");
            if (!relationships.isContact(inviter, u)) throw ApiException.forbidden(CONTACTS_ONLY);
            if (!authz.authorize(inviter, u, Channel.MESSAGE).authorized()) throw ApiException.forbidden("You can't invite this person right now.");
        }
        rateLimiter.check("games:invite:" + inviter, 30, Duration.ofMinutes(10));
    }

    /** Creates PENDING invites, frames the invitees ({@code event}) and pushes {@code game.room.invite}. */
    private void addInvites(Ctx ctx, List<UUID> invitees, Instant now, String event) {
        if (invitees.isEmpty()) return;
        for (UUID u : invitees) {
            GameRoomInvite i = ctx.invite(u).orElse(null);
            if (i == null) { i = new GameRoomInvite(ctx.room.getId(), u, now); ctx.invites.add(i); } else i.setState(InviteState.PENDING);
            invites.save(i);
        }
        frame(ctx, event, invitees);
        List<UUID> others = ctx.humanIds().stream().filter(u -> !invitees.contains(u)).toList();
        frame(ctx, event, others);
        Map<String, String> data = Map.of("roomId", ctx.room.getId().toString(), "game", ctx.room.getGame().name(), "hostId", ctx.room.getHostId().toString(),
                "rematchOf", ctx.room.getRematchOf() == null ? "" : ctx.room.getRematchOf().toString());
        for (UUID u : invitees) {
            events.publishEvent(new DomainEvents.PushRequested(u, null, "game.room.invite", "room:" + ctx.room.getId() + ":invite:" + u, data, false, false));
        }
    }

    private RoomEngine engine(GameRoom room) {
        RoomEngine e = engines.get(room.getGame());
        if (e == null) throw ApiException.badRequest("Unknown game.");
        return e;
    }

    static GameType roomGame(String s) {
        GameType g = GameType.parse(s);
        if (!g.isRoomGame()) throw ApiException.badRequest(g.name() + " is a 1v1 challenge game, not a room game.");
        return g;
    }

    static int maxFor(GameType game) { return switch (game) { case CHESS -> 2; case LUDO, SUDOKU -> 4; default -> 6; }; }
    static Integer teamFor(RoomMode mode, int seat) { return mode == RoomMode.TEAM ? seat % 2 : null; }

    private static List<UUID> distinctOthers(List<UUID> ids, UUID me) {
        if (ids == null) return List.of();
        return ids.stream().filter(Objects::nonNull).filter(u -> !u.equals(me)).distinct().toList();
    }

    private static int freeSeat(Ctx ctx) {
        Set<Integer> taken = ctx.seated().stream().map(GameRoomPlayer::getSeat).collect(Collectors.toSet());
        for (int s = 0; s < ctx.room.getMaxPlayers(); s++) if (!taken.contains(s)) return s;
        throw ApiException.invalidState("This room is full.");
    }

    /** One frame per active device of each recipient, carrying that user's own view (bots have no devices and are skipped). */
    private void frame(Ctx ctx, String event, Collection<UUID> recipients) {
        for (UUID u : new LinkedHashSet<>(recipients)) {
            if (BotUsers.isBot(u)) continue;
            RoomFrame f = new RoomFrame(ctx.room.getId(), event, view(ctx, u));
            devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(u)
                    .forEach(d -> events.publishEvent(new DomainEvents.RealtimeFrame(u, d.getId(), FRAME_TYPE, f)));
        }
    }

    RoomView view(Ctx ctx, UUID viewer) {
        GameRoom room = ctx.room;
        List<GameRoomPlayer> ps = ctx.players.stream().sorted(Comparator.comparingInt(GameRoomPlayer::getSeat)).toList();
        GameRoomPlayer me = ctx.player(viewer).orElse(null);
        Integer mySeat = me == null ? null : me.getSeat();
        boolean hasMatch = room.getStateJson() != null && (room.getState() == RoomState.PLAYING || room.getState() == RoomState.FINISHED);
        Object match = hasMatch && mySeat != null ? engine(room).view(room.getStateJson(), mySeat) : null;
        boolean myTurn = hasMatch && me != null && !me.hasLeft() && room.getState() == RoomState.PLAYING && engine(room).canAct(room.getStateJson(), mySeat);
        boolean canStart = room.getState() == RoomState.LOBBY && room.isHost(viewer) && startBlocker(ctx) == null;
        RoomResult result = null;
        if (room.getState() == RoomState.FINISHED) {
            List<GameRoomPlayer> ranked = ps.stream().filter(p -> p.getResultRank() != null)
                    .sorted(Comparator.comparingInt(GameRoomPlayer::getResultRank).thenComparingInt(GameRoomPlayer::getSeat)).toList();
            Map<UUID, Integer> scores = new LinkedHashMap<>(), deltas = new LinkedHashMap<>();
            ranked.forEach(p -> { scores.put(p.getUserId(), p.getScore() == null ? 0 : p.getScore()); deltas.put(p.getUserId(), p.getRatingDelta() == null ? 0 : p.getRatingDelta()); });
            result = new RoomResult(ranked.stream().map(GameRoomPlayer::getUserId).toList(), ranked.isEmpty() ? null : ranked.get(0).getUserId(), scores, deltas);
        }
        return new RoomView(room.getId(), room.getGame().name(), room.getMode().name(), room.getVisibility().name(), room.getHostId(), room.getState().name(),
                room.getMaxPlayers(), room.getMinPlayers(), room.getCreatedAt(), room.getStartedAt(), room.getFinishedAt(), room.getRematchOf(),
                ps.stream().map(p -> new RoomPlayerView(p.getUserId(), p.getSeat(), p.getTeam(), p.isReady(), p.isConnected(), p.getResultRank(), p.getScore(), p.getRatingDelta(), p.hasLeft(),
                        p.isBot(), p.isBot() ? BotUsers.nameOf(p.getUserId()) : null)).toList(),
                ctx.invites.stream().map(i -> new RoomInviteView(i.getUserId(), i.getState().name())).toList(),
                mySeat, myTurn, canStart, match, result,
                room.getDifficulty() == null ? null : room.getDifficulty().name(), ctx.casual());
    }
}
