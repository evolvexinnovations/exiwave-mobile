import type { LudoView } from '../roomTypes'

/**
 * Which dice value the board should show, and whose it is.
 *
 * The server keeps `dice` only while the roller still has to move a token. A roll with no legal move — every roll
 * before your first 6, since all tokens are still at home — logs `roll` + `noMove`, clears `dice` and passes the turn
 * in the same request. The board used to draw `view.dice` only, so those rolls were never seen by anyone (roller or
 * opponents) until a player had a token out. Now we fall back to the latest `roll` in the log (and `lastRoll`).
 *
 * `key` changes on every roll — even the same number twice in a row — so the die tumbles each time. The server's
 * `rolls` counter is exact; without it we use the log's shape.
 */
export type ShownRoll = { value: number; seat: number; key: string; outcome: 'move' | 'noMove' | 'threeSixes' | null }

const isFace = (v: unknown): v is number => typeof v === 'number' && v >= 1 && v <= 6

export function shownRoll(view: Pick<LudoView, 'dice' | 'turnSeat' | 'log' | 'lastRoll' | 'rolls'>): ShownRoll | null {
  const log = Array.isArray(view.log) ? view.log : []
  let idx = -1
  for (let i = log.length - 1; i >= 0; i--) if (log[i]?.t === 'roll') { idx = i; break }
  const entry = idx >= 0 ? log[idx] : null
  const keyBase = typeof view.rolls === 'number' ? `r${view.rolls}` : `l${log.slice(Math.max(0, idx - 3), idx + 1).map((e) => `${e.t}${e.seat}${e.v ?? ''}`).join(',')}`
  const after = idx >= 0 ? log.slice(idx + 1) : []
  const outcome: ShownRoll['outcome'] = after.some((e) => e.t === 'threeSixes') ? 'threeSixes'
    : after.some((e) => e.t === 'noMove') ? 'noMove'
    : after.some((e) => e.t === 'move' || e.t === 'capture' || e.t === 'home') ? 'move' : null
  if (isFace(view.dice)) return { value: view.dice, seat: view.turnSeat, key: keyBase, outcome: null }
  if (entry && isFace(entry.v)) return { value: entry.v, seat: entry.seat, key: keyBase, outcome }
  if (isFace(view.lastRoll)) return { value: view.lastRoll, seat: view.turnSeat, key: keyBase, outcome: null }
  return null
}
