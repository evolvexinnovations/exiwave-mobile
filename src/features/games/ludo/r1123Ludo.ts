/**
 * Exi Ludo — tester round 23 Nov 2026 (rows 37, 112–116). Pure helpers (no react-native imports), tested in
 * test/r1123-games.test.ts:
 *   - the seat ↔ colour ↔ board-corner mapping used by the lobby colour picker and the players around the board,
 *   - each player's status chip (turn / away + robot n of 5 / eliminated / left / finished / home count),
 *   - step-by-step token paths (a token walks the dice value one square at a time),
 *   - new Home arrivals (pin marker + 1-second sparkle),
 *   - the fixed-height budget that lets the whole game fit a 360×640 dp phone without scrolling.
 */
import type { LudoView, RoomPlayer, RoomView } from '../roomTypes'
import { ludoCellFor, LUDO_MIN_CELL } from './fit'

// ---------------------------------------------------------------- colours

/** Seat = colour = board corner (geometry.ts): 0 red top-left, 1 green top-right, 2 yellow bottom-right, 3 blue bottom-left. */
export type LudoColorKey = 'red' | 'green' | 'yellow' | 'blue'
export const LUDO_COLOR_KEYS: readonly LudoColorKey[] = ['red', 'green', 'yellow', 'blue']
/** Order the tester lists them in (Red, Green, Blue, Yellow) → seats. */
export const LUDO_PICK_ORDER: readonly number[] = [0, 1, 3, 2]
export type Corner = 'tl' | 'tr' | 'br' | 'bl'
export const SEAT_CORNER: readonly Corner[] = ['tl', 'tr', 'br', 'bl']

export interface ColorChoice { seat: number; key: LudoColorKey; takenBy: string | null; mine: boolean; free: boolean }

/** The four colours for the lobby: who holds each (players who left don't hold one); a colour held by someone else is not selectable. */
export function colorChoices(players: Pick<RoomPlayer, 'userId' | 'seat' | 'left'>[], myId: string | null): ColorChoice[] {
  return LUDO_PICK_ORDER.map((seat) => {
    const p = players.find((x) => x.seat === seat && !x.left)
    const mine = !!p && !!myId && p.userId === myId
    return { seat, key: LUDO_COLOR_KEYS[seat], takenBy: p?.userId ?? null, mine, free: !p }
  })
}

/** Seats shown around the board: every seated colour (seats may be any of 0–3 once colours are picked). */
export function seatsAtTable(players: Pick<RoomPlayer, 'seat'>[], view?: Pick<LudoView, 'tokens'> | null): number[] {
  const set = new Set<number>()
  players.forEach((p) => { if (p.seat >= 0 && p.seat <= 3) set.add(p.seat) })
  if (view?.tokens) Object.keys(view.tokens).forEach((k) => { const n = Number(k); if (n >= 0 && n <= 3) set.add(n) })
  return [...set].sort((a, b) => a - b)
}

// ---------------------------------------------------------------- statuses

export type LudoStatusKind = 'turn' | 'away' | 'eliminated' | 'left' | 'finished' | 'idle' | 'empty'
export interface LudoSeatStatus {
  kind: LudoStatusKind
  /** Robot turns used while away (0 when present). */
  robotTurns: number
  maxRobotTurns: number
  home: number
  total: number
  /** 1-based finishing place, when finished. */
  place: number | null
  /** True when the robot is playing this very turn (the seat is away and it is their turn). */
  robotNow: boolean
}

type StatusView = Pick<LudoView, 'turnSeat' | 'tokens' | 'finished' | 'phase'> & {
  away?: number[]; eliminated?: number[]; robotTurns?: Record<string, number>; maxRobotTurns?: number; left?: number[]; tokensPer?: number
}

/**
 * One status per seat — never "Waiting" for everybody: the player on turn is highlighted, others show their Home
 * count; away players show the Away symbol and the robot's n-of-5; eliminated / left / finished are explicit.
 */
export function seatStatus(view: StatusView, seat: number, player: Pick<RoomPlayer, 'left'> | null | undefined, roomPlaying = true): LudoSeatStatus {
  const toks = view.tokens?.[String(seat)] ?? []
  const home = toks.filter((x) => x >= 57).length
  const total = toks.length || view.tokensPer || 4
  const robotTurns = Number(view.robotTurns?.[String(seat)] ?? 0) || 0
  const maxRobotTurns = view.maxRobotTurns ?? 5
  const finishedIdx = (view.finished ?? []).indexOf(seat)
  const away = (view.away ?? []).includes(seat)
  const base = { robotTurns, maxRobotTurns, home, total: (view.eliminated ?? []).includes(seat) ? (view.tokensPer ?? 4) : total, place: null as number | null, robotNow: false }
  if (!player) return { ...base, kind: 'empty' }
  if ((view.eliminated ?? []).includes(seat)) return { ...base, kind: 'eliminated' }
  if (player.left || (view.left ?? []).includes(seat)) return { ...base, kind: 'left' }
  if (finishedIdx >= 0) return { ...base, kind: 'finished', place: finishedIdx + 1 }
  const onTurn = roomPlaying && view.phase !== 'DONE' && view.turnSeat === seat
  if (away) return { ...base, kind: 'away', robotNow: onTurn }
  if (onTurn) return { ...base, kind: 'turn' }
  return { ...base, kind: 'idle' }
}

/** Whether I am currently away (the robot is standing in for me) — the screen offers "I'm back". */
export function iAmAway(view: StatusView, mySeat: number | null | undefined): boolean {
  return mySeat != null && (view.away ?? []).includes(mySeat)
}

/** The robot's "chance n of 5" text pieces for an away seat. */
export function robotChance(st: Pick<LudoSeatStatus, 'robotTurns' | 'maxRobotTurns'>): { used: number; left: number; max: number } {
  const used = Math.max(0, Math.min(st.maxRobotTurns, st.robotTurns))
  return { used, left: st.maxRobotTurns - used, max: st.maxRobotTurns }
}

// ---------------------------------------------------------------- movement

/**
 * Positions a token passes through, one per dice pip, ending at `to` (excluding `from`). Leaving base is one step
 * onto the start square; a capture (sent back to base) or any backwards jump is a single step; no change → [].
 */
export function ludoPath(from: number, to: number): number[] {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) return []
  if (to < 0) return [to]
  if (from < 0) return to === 0 ? [0] : [to]
  if (to < from) return [to]
  const out: number[] = []
  for (let p = from + 1; p <= Math.min(to, 57); p++) out.push(p)
  return out
}

/** Duration of one step of the walk (ms). The whole walk stays under ~1 s even for a 6. */
export const LUDO_STEP_MS = 140

/** Seats whose Home count went up between two token snapshots (each → number of new arrivals). */
export function homeArrivals(prev: Record<string, number[]> | null | undefined, next: Record<string, number[]> | null | undefined): Record<number, number> {
  const out: Record<number, number> = {}
  if (!prev || !next) return out
  for (const k of Object.keys(next)) {
    const before = (prev[k] ?? []).filter((x) => x >= 57).length
    const after = (next[k] ?? []).filter((x) => x >= 57).length
    if (after > before) out[Number(k)] = after - before
  }
  return out
}

/** How long the Home sparkle plays (tester: one second). */
export const HOME_SPARKLE_MS = 1000

// ---------------------------------------------------------------- dice placement

/**
 * Where a roll is shown: MY rolls on the big dice at the bottom centre; another player's roll as a small animated
 * dice beside THEIR avatar (only the latest roll, so the table never shows stale dice).
 */
export function diceSpot(rollSeat: number | null | undefined, mySeat: number | null | undefined): 'center' | 'avatar' | null {
  if (rollSeat == null) return null
  return mySeat != null && rollSeat === mySeat ? 'center' : 'avatar'
}

/** Only the active player may roll (the server refuses everyone else with "Not your turn"). */
export function canRollNow(room: Pick<RoomView, 'myTurn' | 'mySeat' | 'state'>, view: Pick<LudoView, 'turnSeat' | 'phase'>, busy: boolean, away = false): boolean {
  return !busy && !away && room.state === 'PLAYING' && room.myTurn && view.turnSeat === room.mySeat && view.phase === 'ROLL'
}

// ---------------------------------------------------------------- fitting the screen (row 37)

/** Fixed parts of the Ludo play screen (dp), below the app header: top player strip, bottom strip with the big dice, event line, gaps. */
export const LUDO_LAYOUT = {
  /** Player cards above the board (seats 0 and 1). */
  topStrip: 52,
  /** Player cards + the big dice below the board (seats 3 and 2). */
  bottomStrip: 88,
  /** One-line event ticker. */
  ticker: 22,
  /** Vertical gaps between the four rows + screen padding. */
  gaps: 4 * 6 + 8,
  /** Side padding. */
  sidePad: 10
} as const

export function ludoFixedHeight(): number {
  return LUDO_LAYOUT.topStrip + LUDO_LAYOUT.bottomStrip + LUDO_LAYOUT.ticker + LUDO_LAYOUT.gaps
}

/**
 * Cell size for a phone: window height minus status bar, navigation bar and the app header, minus the fixed parts.
 * `fits` is false only when even the smallest board (LUDO_MIN_CELL) would not fit.
 */
export function ludoFitFor(windowW: number, windowH: number, insets: { top: number; bottom: number }, headerH = 56): { cell: number; fits: boolean; boardArea: number } {
  const areaH = windowH - insets.top - insets.bottom - headerH - ludoFixedHeight()
  const areaW = windowW - 2 * LUDO_LAYOUT.sidePad
  const cell = ludoCellFor(areaW, areaH)
  const byH = Math.floor(Math.max(0, areaH - 5) / 15.9)
  return { cell, fits: byH >= LUDO_MIN_CELL, boardArea: areaH }
}

// ---------------------------------------------------------------- my games (row 116)

/** A room stays in my "Continue playing" only while I'm seated and haven't left it. */
export function stillMine(v: Pick<RoomView, 'players' | 'state'> | null | undefined, myId: string | null): boolean {
  if (!v || !myId) return false
  const me = v.players.find((p) => p.userId === myId)
  return !!me && !me.left
}

/** Final ranking rows with the Eliminated / Left marks (Ludo result screen). */
export function rankingMarks(view: Pick<StatusView, 'eliminated' | 'left'> | null | undefined, players: Pick<RoomPlayer, 'userId' | 'seat' | 'left'>[]): Record<string, 'eliminated' | 'left' | null> {
  const out: Record<string, 'eliminated' | 'left' | null> = {}
  for (const p of players) {
    out[p.userId] = (view?.eliminated ?? []).includes(p.seat) ? 'eliminated' : p.left ? 'left' : null
  }
  return out
}
