/**
 * Multiplayer rooms (Exi Ludo, Chess, Sudoku) — mirrors the shared games-platform contract plus the bots and
 * chess-sudoku deltas: `/api/v1/games/rooms*`, `/rivalry/{id}`, `/profile/{id}` and the `game.room` realtime frame.
 * Play is friends-only (private rooms) or vs computer players; there is no public matchmaking.
 */
import type { GameType, RatingView } from './types'

export type RoomGameType = 'LUDO' | 'CHESS' | 'SUDOKU'
/** Every game that has a rating / leaderboard (1v1 challenges + rooms). */
export type AnyGameType = GameType | RoomGameType
export type RoomMode = 'CLASSIC' | 'QUICK' | 'TEAM'
export type RoomVisibility = 'PRIVATE' | 'PUBLIC'
export type RoomState = 'LOBBY' | 'PLAYING' | 'FINISHED' | 'ABANDONED'
export type InviteState = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED'
export type Tier = 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Diamond' | 'Master'
/** Computer-player strength (bots contract). */
export type BotDifficulty = 'EASY' | 'NORMAL' | 'HARD'

export interface RoomPlayer {
  userId: string
  seat: number
  team: number | null
  ready: boolean
  connected: boolean
  resultRank: number | null
  score: number | null
  ratingDelta: number | null
  left: boolean
  /** Server-seated computer player (bots contract). Absent/false for humans. */
  bot?: boolean
  /** Bots contract: filled for bot seats only ("Exi Bot Nova"); humans resolve via contacts/profiles. */
  displayName?: string | null
}

export interface RoomInvite { userId: string; state: InviteState }

export interface RoomResult {
  ranking: string[]
  winnerId: string | null
  scores: Record<string, number>
  ratingDeltas: Record<string, number>
}

export interface RoomView {
  id: string
  game: RoomGameType
  mode: RoomMode
  visibility: RoomVisibility
  hostId: string
  state: RoomState
  maxPlayers: number
  minPlayers: number
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  rematchOf: string | null
  players: RoomPlayer[]
  invites: RoomInvite[]
  mySeat: number | null
  myTurn: boolean
  canStart: boolean
  /** Engine view for my seat; null in LOBBY. Shape depends on `game`. */
  match: LudoView | ChessView | SudokuView | null
  /** Only set by the server once the match is over — the UI never declares a winner before this. */
  result: RoomResult | null
  /** Bots contract: strength of the computer players in this room (null/absent when there are none). */
  difficulty?: BotDifficulty | null
  /** Bots contract: true when the match does not touch ratings (vs computer / practice). */
  casual?: boolean
}

/** GET /rooms?state=… (backend RoomDtos.RoomSummary): player ids only, plus my rank/score/delta when finished. */
export interface RoomSummary {
  id: string
  /** Finished history may still name a retired game (BLITZ). */
  game: RoomGameType | RetiredGameType
  mode: RoomMode
  visibility: RoomVisibility
  hostId: string
  state: RoomState
  playerCount: number
  maxPlayers: number
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  /** Seated players' user ids in seat order. */
  players: string[]
  myRank: number | null
  myScore: number | null
  myRatingDelta: number | null
  /** Bots contract (optional on older summaries): practice room / computer players present. */
  casual?: boolean
  bots?: number
  difficulty?: BotDifficulty | null
}

export function summaryOf(v: RoomView, myId: string | null): RoomSummary {
  const me = v.players.find((p) => p.userId === myId)
  return {
    id: v.id, game: v.game, mode: v.mode, visibility: v.visibility, hostId: v.hostId, state: v.state,
    playerCount: v.players.filter((p) => !p.left).length, maxPlayers: v.maxPlayers, createdAt: v.createdAt, startedAt: v.startedAt, finishedAt: v.finishedAt,
    players: v.players.map((p) => p.userId),
    casual: isCasualRoom(v), bots: v.players.filter((p) => isBotPlayer(p)).length, difficulty: v.difficulty ?? null,
    myRank: me?.resultRank ?? (v.result && myId ? v.result.ranking.indexOf(myId) + 1 || null : null),
    myScore: me?.score ?? v.result?.scores?.[myId ?? ''] ?? null,
    myRatingDelta: me?.ratingDelta ?? v.result?.ratingDeltas?.[myId ?? ''] ?? null
  }
}

// ---------------------------------------------------------------- Ludo

export type LudoPhase = 'ROLL' | 'MOVE' | 'DONE'
/** Token position: -1 base, 0..50 track relative to that seat's start, 51..56 home column, 57 home. */
export type LudoPos = number
export interface LudoView {
  phase: LudoPhase
  turnSeat: number
  dice: number | null
  legalTokens: number[]
  tokens: Record<string, LudoPos[]>
  sixes: number
  turnEndsAt: string | number | null
  /** Backend LudoEngine.log: `t` = roll | move | capture | home | noMove | threeSixes | timeout | left | finished; `v` = dice or token. */
  log: LudoLogEntry[]
  finished: number[]
  lastRoll?: number | null
  /** How many times the dice have been rolled this match (server counter; changes on every roll). */
  rolls?: number
  tokensPer?: number
  ranking?: number[]
  /** 23 Nov: seats whose turn timed out — a robot is playing for them (shorter robot turns). */
  away?: number[]
  /** 23 Nov: robot turns used per away seat ("0": 3); elimination at `maxRobotTurns` (5). */
  robotTurns?: Record<string, number>
  maxRobotTurns?: number
  /** 23 Nov: seats out of the game after five robot turns (their token arrays are empty). */
  eliminated?: number[]
  /** Seats that left (engine copy; eliminated seats are listed here too). */
  left?: number[]
  /** Computer-player seats (never marked away). */
  bots?: number[]
}
export interface LudoLogEntry { t: string; seat: number; v?: number }

// ---------------------------------------------------------------- Chess (chess-sudoku contract §4)

export type ChessColor = 'w' | 'b'
export type ChessReason = 'checkmate' | 'resignation' | 'timeout' | 'stalemate' | 'agreement' | 'fifty_moves' | 'threefold' | 'insufficient_material' | 'abandoned'
export interface ChessView {
  fen: string
  /** Side to move. */
  turn: ChessColor
  /** My colour (seat 0 = white, seat 1 = black). */
  mySide: ChessColor
  /** SAN, last 200. */
  moves: string[]
  ply: number
  /** from → to[] for MY pieces on MY turn; {} otherwise. Promotion squares appear once; send `promotion` with the move. */
  legal: Record<string, string[]>
  inCheck: boolean
  lastMove: { from: string; to: string; san?: string } | null
  /** ms remaining per colour as of `turnStartedAt`; the side to move keeps ticking client-side. */
  clocks: { w: number; b: number }
  turnStartedAt: number | string | null
  /** Seat that offered a draw, pending. */
  drawOffer: number | null
  /** Pieces captured BY white / BY black (uppercase = white piece). */
  captured: { w: string[]; b: string[] }
  result: { winner: ChessColor | null; reason: ChessReason | string } | null
  halfmoveClock?: number
}

// ---------------------------------------------------------------- Sudoku (chess-sudoku contract §5)

export interface SudokuMine {
  /** 81 chars, '0' = empty: givens + my correct entries and hints. */
  board: string
  mistakes: number
  hintsLeft: number
  done: boolean
  eliminated: boolean
  /** Set once done (or eliminated); live timer client-side from startedAt + 30 s per hint used. */
  elapsedMs: number | null
  last: { r: number; c: number; v: number; ok: boolean; hint: boolean } | null
}
export interface SudokuOther { seat: number; filled: number; mistakes: number; done: boolean; eliminated: boolean }
export interface SudokuView {
  difficulty: BotDifficulty | string
  startedAt: number | string | null
  /** 81 chars, '0' = empty. */
  givens: string
  mine: SudokuMine | null
  others: SudokuOther[]
  result: { winnerSeat: number | null; ranking: number[] } | null
}
export const SUDOKU_MAX_MISTAKES = 3
export const SUDOKU_MAX_HINTS = 3
export const SUDOKU_HINT_PENALTY_MS = 30_000

// ---------------------------------------------------------------- rivalry / profile

export type Outcome = 'won' | 'lost' | 'draw'
export interface RivalryRecent {
  roomId?: string | null
  challengeId?: string | null
  game: HistoryGameType
  outcome?: Outcome
  won?: boolean
  lost?: boolean
  draw?: boolean
  finishedAt: string
  /** Bots contract: this result was against computer players (no rating effect). */
  vsComputer?: boolean
}
export interface Rivalry {
  userId: string
  wins: number
  losses: number
  draws: number
  mostPlayedGame: HistoryGameType | null
  recent: RivalryRecent[]
}

export interface PlayerProfile {
  userId: string
  displayName: string
  played: number
  wins: number
  losses: number
  winRate: number
  tier: Tier | string
  ratings: (RatingView & { tier?: Tier | string })[]
  recent: RivalryRecent[]
}

// ---------------------------------------------------------------- helpers

export const ROOM_GAMES: RoomGameType[] = ['LUDO', 'CHESS', 'SUDOKU']
/** Catalog order on the games home. */
// Rock-Paper-Scissors was retired from the app (2026-10-27); old RPS matches still render in history.
export const ALL_GAMES: AnyGameType[] = ['LUDO', 'CHESS', 'SUDOKU', 'TICTACTOE']
export function isRoomGame(g: string): g is RoomGameType { return g === 'LUDO' || g === 'CHESS' || g === 'SUDOKU' }

/** Seats per friend room (contract §3). Sudoku solo (1 seat) only exists via /rooms/solo with bots 0. */
export const ROOM_LIMITS: Record<RoomGameType, { min: number; max: number }> = {
  LUDO: { min: 2, max: 4 },
  CHESS: { min: 2, max: 2 },
  SUDOKU: { min: 2, max: 4 }
}

/** Tier from a rating (contract: Bronze<1100, Silver<1250, Gold<1400, Platinum<1600, Diamond<1800, Master>=1800). */
export function tierFor(rating: number): Tier {
  if (rating < 1100) return 'Bronze'
  if (rating < 1250) return 'Silver'
  if (rating < 1400) return 'Gold'
  if (rating < 1600) return 'Platinum'
  if (rating < 1800) return 'Diamond'
  return 'Master'
}

export function toMs(v: string | number | null | undefined): number | null {
  if (v == null) return null
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v
  const n = Date.parse(v)
  return Number.isNaN(n) ? null : n
}

export function outcomeOf(r: RivalryRecent): Outcome {
  if (r.outcome) return r.outcome
  if (r.won) return 'won'
  if (r.lost) return 'lost'
  return 'draw'
}

export function roomRoute(id: string): string { return `/game/room/${id}` }

// ---------------------------------------------------------------- bots (computer players)

/** Fixed bot user ids from the bots contract; the server seats them, the client only recognises them. */
export const BOT_IDS = ['00000000-0000-4000-8000-00000000b071', '00000000-0000-4000-8000-00000000b072', '00000000-0000-4000-8000-00000000b073'] as const
export const BOT_NAMES: Record<string, string> = {
  '00000000-0000-4000-8000-00000000b071': 'Nova',
  '00000000-0000-4000-8000-00000000b072': 'Pixel',
  '00000000-0000-4000-8000-00000000b073': 'Zed'
}
export function isBotId(id: string | null | undefined): boolean { return !!id && (id in BOT_NAMES || /^00000000-0000-4000-8000-00000000b0[0-9a-f]{2}$/i.test(id)) }
export function isBotPlayer(p: { userId: string; bot?: boolean } | null | undefined): boolean { return !!p && (p.bot === true || isBotId(p.userId)) }
export function botName(id: string, displayName?: string | null): string { return (displayName ? displayName.replace(/^exi\s*bot\s+/i, '') : '') || BOT_NAMES[id] || 'Exi' }
/** Casual = no rating change: the server's flag, falling back to "has at least one computer player". */
export function isCasualRoom(v: Pick<RoomView, 'casual' | 'players'>): boolean { return v.casual === true || v.players.some((p) => isBotPlayer(p)) }
export function roomHasBots(v: Pick<RoomView, 'players'>): boolean { return v.players.some((p) => isBotPlayer(p)) }
/** Summary rows: the server may say so, else recognise the fixed bot ids among the seated players. */
export function summaryHasBots(s: Pick<RoomSummary, 'players' | 'bots'>): boolean { return (s.bots ?? 0) > 0 || s.players.some((id) => isBotId(id)) }
export function summaryIsCasual(s: Pick<RoomSummary, 'players' | 'bots' | 'casual'>): boolean { return s.casual === true || summaryHasBots(s) }
/** Team index for a seat in TEAM mode (contract: seats 1+3 vs 2+4 → team = seat % 2, unless the server says otherwise). */
export function teamOf(p: Pick<RoomPlayer, 'seat' | 'team'>): number { return p.team ?? p.seat % 2 }
/** Solo-play caps: Ludo 1–3 computer players, Chess exactly 1, Sudoku 0 (just the puzzle) to 3 racing bots. */
export const SOLO_BOT_LIMITS: Record<RoomGameType, { min: number; max: number }> = { LUDO: { min: 1, max: 3 }, CHESS: { min: 1, max: 1 }, SUDOKU: { min: 0, max: 3 } }
/** Retired games still show up in history / ratings (read-only). */
export type RetiredGameType = 'BLITZ' | 'QUIZ'
export type HistoryGameType = AnyGameType | RetiredGameType
export function isRetiredGame(g: string): g is RetiredGameType { return g === 'BLITZ' || g === 'QUIZ' }
export const DIFFICULTIES: BotDifficulty[] = ['EASY', 'NORMAL', 'HARD']
