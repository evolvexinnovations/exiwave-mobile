import { create } from 'zustand'
import { gamesApi } from '../../modules/games'
import { realtime, type RealtimeFrame } from '../../core/realtime/ws'
import type { BestOf, ChallengeView, GameType, Leaderboard, RatingView } from './types'
import type { AnyGameType } from './roomTypes'

/**
 * Online games state: the caller's challenges (pending, live and recent results), own ratings and
 * the per-game leaderboard. Kept in sync by `game.*` realtime frames (see subscribeGamesRealtime);
 * every mutation also applies the server's returned view immediately so the UI never waits on a frame.
 */
interface GamesState {
  challenges: Record<string, ChallengeView>
  loaded: boolean
  loading: boolean
  ratings: RatingView[]
  leaderboards: Partial<Record<AnyGameType, Leaderboard>>
  /** Challenge ids whose latest server update arrived while the screen wasn't showing them (badge). */
  unseen: string[]

  upsert: (c: ChallengeView) => void
  markSeen: (id: string) => void
  load: () => Promise<void>
  loadChallenge: (id: string) => Promise<ChallengeView>
  loadRatings: () => Promise<void>
  loadLeaderboard: (game: AnyGameType) => Promise<void>
  create: (opponentId: string, game: GameType, bestOf: BestOf) => Promise<ChallengeView>
  accept: (id: string) => Promise<ChallengeView>
  decline: (id: string) => Promise<ChallengeView>
  move: (id: string, payload: Record<string, unknown>) => Promise<ChallengeView>
  reset: () => void
}

export const useGames = create<GamesState>()((set, get) => ({
  challenges: {},
  loaded: false,
  loading: false,
  ratings: [],
  leaderboards: {},
  unseen: [],

  upsert: (c) => set((s) => ({ challenges: { ...s.challenges, [c.id]: c } })),
  markSeen: (id) => set((s) => (s.unseen.includes(id) ? { unseen: s.unseen.filter((x) => x !== id) } : s)),

  load: async () => {
    if (get().loading) return
    set({ loading: true })
    try {
      const list = await gamesApi.myChallenges()
      const map: Record<string, ChallengeView> = {}
      for (const c of list) map[c.id] = c
      set({ challenges: map, loaded: true })
    } finally {
      set({ loading: false })
    }
  },
  loadChallenge: async (id) => {
    const c = await gamesApi.getChallenge(id)
    get().upsert(c)
    return c
  },
  loadRatings: async () => set({ ratings: await gamesApi.myRatings() }),
  loadLeaderboard: async (game) => {
    const lb = await gamesApi.leaderboard(game)
    set((s) => ({ leaderboards: { ...s.leaderboards, [game]: lb } }))
  },
  create: async (opponentId, game, bestOf) => {
    const c = await gamesApi.createChallenge(opponentId, game, bestOf)
    get().upsert(c)
    return c
  },
  accept: async (id) => {
    const c = await gamesApi.accept(id)
    get().upsert(c)
    return c
  },
  decline: async (id) => {
    const c = await gamesApi.decline(id)
    get().upsert(c)
    return c
  },
  move: async (id, payload) => {
    const c = await gamesApi.move(id, payload)
    get().upsert(c)
    if (c.state === 'FINISHED') void get().loadRatings().catch(() => undefined)
    return c
  },
  reset: () => set({ challenges: {}, loaded: false, ratings: [], leaderboards: {}, unseen: [] })
}))

/** Frame types the backend emits: game.challenge (new, to the opponent), game.update (accept/decline/expire), game.move (state changed / finished). */
export function isGameFrame(frame: RealtimeFrame): boolean {
  return frame.type === 'game.challenge' || frame.type === 'game.update' || frame.type === 'game.move'
}

let unsubscribe: (() => void) | null = null
let subscribers = 0

/**
 * Starts applying `game.*` frames to the store (ref-counted; call the returned function on unmount).
 * The frame payload is the caller's ChallengeView, already masked by the server.
 */
export function subscribeGamesRealtime(): () => void {
  subscribers++
  if (!unsubscribe) {
    unsubscribe = realtime.on((frame) => {
      if (frame.type === 'realtime.connected') {
        if (useGames.getState().loaded) void useGames.getState().load().catch(() => undefined)
        return
      }
      if (!isGameFrame(frame)) return
      const c = frame.data as unknown as ChallengeView
      if (!c || typeof c.id !== 'string') return
      useGames.getState().upsert(c)
      if (frame.type !== 'game.move' || c.state === 'FINISHED') {
        useGames.setState((s) => (s.unseen.includes(c.id) ? s : { unseen: [...s.unseen, c.id] }))
      }
      if (c.state === 'FINISHED') void useGames.getState().loadRatings().catch(() => undefined)
    })
  }
  return () => {
    subscribers = Math.max(0, subscribers - 1)
    if (subscribers === 0 && unsubscribe) { unsubscribe(); unsubscribe = null }
  }
}

// ---- selectors / helpers shared by the screens

export function sideOf(c: ChallengeView, myId: string | null): 'challenger' | 'opponent' {
  return c.challengerId === myId ? 'challenger' : 'opponent'
}
export function otherOf(c: ChallengeView, myId: string | null): string {
  return c.challengerId === myId ? c.opponentId : c.challengerId
}
export function myScore(c: ChallengeView, myId: string | null): number {
  return sideOf(c, myId) === 'challenger' ? c.scoreChallenger : c.scoreOpponent
}
export function theirScore(c: ChallengeView, myId: string | null): number {
  return sideOf(c, myId) === 'challenger' ? c.scoreOpponent : c.scoreChallenger
}
export function myDelta(c: ChallengeView, myId: string | null): number | null {
  return sideOf(c, myId) === 'challenger' ? c.ratingDeltaChallenger : c.ratingDeltaOpponent
}
export type MatchOutcome = 'won' | 'lost' | 'draw'
export function outcomeFor(c: ChallengeView, myId: string | null): MatchOutcome | null {
  if (c.state !== 'FINISHED') return null
  if (!c.winnerId) return 'draw'
  return c.winnerId === myId ? 'won' : 'lost'
}
export function ratingFor(ratings: RatingView[], game: AnyGameType): RatingView | undefined {
  return ratings.find((r) => r.game === game)
}
/** Level progress 0..1 toward the next level (5 wins per level). */
export function levelProgress(wins: number): number {
  return (wins % 5) / 5
}
