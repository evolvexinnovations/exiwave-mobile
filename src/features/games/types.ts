/** Mirrors com.exiwave.games.dto.GameDtos + the engine state documents (moves_json). */

import type { AnyGameType, HistoryGameType, Tier } from './roomTypes'

export type GameType = 'TICTACTOE' | 'RPS'
export type ChallengeState = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'FINISHED'
export type BestOf = 1 | 3 | 5
export type SideKey = 'challenger' | 'opponent'

export interface RatingView {
  userId: string
  /** The server lists every game, including retired ones (old numbers stay visible). */
  game: HistoryGameType
  /** Rating tier (Bronze…Master); added with the rooms platform, may be absent from older servers. */
  tier?: Tier | string
  rating: number
  wins: number
  losses: number
  draws: number
  streak: number
  bestStreak: number
  level: number
}

export interface ChallengeView {
  id: string
  game: GameType
  challengerId: string
  opponentId: string
  state: ChallengeState
  bestOf: number
  level: number
  createdAt: string
  expiresAt: string
  finishedAt: string | null
  winnerId: string | null
  scoreChallenger: number
  scoreOpponent: number
  ratingDeltaChallenger: number | null
  ratingDeltaOpponent: number | null
  /** Engine state as the caller may see it (null while PENDING). Shape depends on `game`. */
  matchState: TicTacToeState | RpsState | null
  /** Caller can act right now (answer a pending challenge, or make a move). */
  myTurn: boolean
  /** Caller's rating for this game after a FINISHED match. */
  myRating: RatingView | null
}

export type Mark = 'X' | 'O'
export type Cell = Mark | null
export interface TicTacToeState {
  bestOf: number
  round: number
  board: Cell[]
  turn: Mark
  roundOver: boolean
  roundWinner: Mark | 'draw' | null
  line: number[] | null
  wins: { challenger: number; opponent: number; draws: number }
  finished: boolean
  winner: SideKey | 'draw' | null
}

export type Hand = 'rock' | 'paper' | 'scissors'
export interface RpsRound { round: number; challenger: Hand; opponent: Hand; winner: SideKey | 'draw' }
export interface RpsState {
  bestOf: number
  round: number
  /** Your own pick, or 'HIDDEN' when the other player has picked and you haven't seen it. */
  picks: { challenger: Hand | 'HIDDEN' | null; opponent: Hand | 'HIDDEN' | null }
  lastRound: RpsRound | null
  history: RpsRound[]
  wins: { challenger: number; opponent: number; draws: number }
  finished: boolean
  winner: SideKey | null
}

export interface LeaderboardEntry {
  rank: number
  userId: string
  displayName: string
  avatarUpdatedAt: string | null
  rating: number
  wins: number
  losses: number
  streak: number
  level: number
  tier?: Tier | string
  me: boolean
}

export interface Leaderboard { game: AnyGameType; entries: LeaderboardEntry[]; mine: LeaderboardEntry }

/** Route for each game screen; `?challenge=<id>` switches it to online mode. */
export const GAME_ROUTES: Record<GameType, string> = {
  TICTACTOE: '/game/tictactoe',
  RPS: '/game/rps'
}
