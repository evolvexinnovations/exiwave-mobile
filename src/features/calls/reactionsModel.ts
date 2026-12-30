/**
 * Call reactions and raised hands (contract §9), carried on the LiveKit data channel (reliable):
 *   {t:'react', emoji}  → a floating emoji over the sender's tile for 3 s
 *   {t:'hand', up}      → a ✋ badge on the sender's tile until lowered (or they leave)
 * Pure state model (no React / native), so it is unit-tested.
 */
export const CALL_REACTIONS = ['👍', '❤️', '😂', '😮', '👏', '🎉'] as const
export const REACTION_MS = 3000
/** At most this many emoji float over one tile at a time (a flood of taps can't bury the screen). */
export const MAX_FLOATING_PER_TILE = 6

/**
 * TC-343: a reaction carries its own id (duplicates dropped) and the sender's time (stale ones dropped);
 * the participant is the data channel's sender and the session is the room it arrived in.
 */
export type CallDataMsg = { t: 'react'; emoji: string; id?: string; at?: number } | { t: 'hand'; up: boolean }
export type Floating = { id: string; from: string; emoji: string; at: number }
export type ReactionsState = { floating: Floating[]; hands: Record<string, boolean> }

export const EMPTY_REACTIONS: ReactionsState = { floating: [], hands: {} }

/** Validate a data-channel payload; anything else (captions etc.) → null. */
export function parseCallData(p: Record<string, unknown> | null | undefined): CallDataMsg | null {
  if (!p || typeof p !== 'object') return null
  if (p.t === 'react' && typeof p.emoji === 'string') {
    const emoji = p.emoji.trim()
    // A single emoji (with modifiers/ZWJ) is short; refuse arbitrary text riding on the reaction.
    if (!emoji || emoji.length > 16) return null
    const out: CallDataMsg = { t: 'react', emoji }
    if (typeof p.id === 'string' && p.id.length > 0 && p.id.length <= 40) out.id = p.id
    if (typeof p.at === 'number' && Number.isFinite(p.at)) out.at = p.at
    return out
  }
  if (p.t === 'hand' && typeof p.up === 'boolean') return { t: 'hand', up: p.up }
  return null
}

/** Apply one reaction / hand message from `from` (a userId) at `now`. */
export function applyCallData(s: ReactionsState, from: string, msg: CallDataMsg, now: number, id: string): ReactionsState {
  if (!from) return s
  if (msg.t === 'hand') {
    if (!!s.hands[from] === msg.up) return s
    const hands = { ...s.hands }
    if (msg.up) hands[from] = true; else delete hands[from]
    return { ...s, hands }
  }
  const mine = s.floating.filter((f) => f.from === from)
  const drop = mine.length >= MAX_FLOATING_PER_TILE ? mine[0].id : null
  return { ...s, floating: [...s.floating.filter((f) => f.id !== drop), { id, from, emoji: msg.emoji, at: now }] }
}

/** Remove reactions older than REACTION_MS. Returns the same object when nothing expired. */
export function pruneFloating(s: ReactionsState, now: number): ReactionsState {
  const keep = s.floating.filter((f) => now - f.at < REACTION_MS)
  return keep.length === s.floating.length ? s : { ...s, floating: keep }
}

/** Someone left the call: their hand goes down and their reactions vanish. */
export function forgetParticipant(s: ReactionsState, who: string): ReactionsState {
  if (!s.hands[who] && !s.floating.some((f) => f.from === who)) return s
  const hands = { ...s.hands }; delete hands[who]
  return { floating: s.floating.filter((f) => f.from !== who), hands }
}

export function floatingFor(s: ReactionsState, who: string): Floating[] {
  return s.floating.filter((f) => f.from === who)
}

// ---------------------------------------------------------------- TC-343 (1 Dec)

/** A reaction older than this (by the sender's clock, generous for phones whose clocks differ) is stale. */
export const REACTION_STALE_MS = 60_000

/**
 * Should this reaction be shown? Not when the same id was already shown (a resend / duplicate delivery), not when
 * it is stale (sent long ago — e.g. queued while a connection was down). `seen` remembers recent ids.
 */
export function acceptReaction(seen: Set<string>, msg: CallDataMsg, now: number): boolean {
  if (msg.t !== 'react') return true
  if (msg.at != null && Math.abs(now - msg.at) > REACTION_STALE_MS) return false
  if (msg.id) {
    if (seen.has(msg.id)) return false
    seen.add(msg.id)
    if (seen.size > 400) { const first = seen.values().next().value; if (first !== undefined) seen.delete(first) }
  }
  return true
}

/** A steady sideways lane (-1, 0, 1) per reaction, from its id — it never jumps when others finish. */
export function laneOf(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return (Math.abs(h) % 3) - 1
}

/**
 * How far an emoji rises from the avatar's centre: up to `maxTravel`, but never above `topLimit` (the status
 * bar / header), so it stays fully visible. The controls are below the avatar, so a rising emoji never reaches them.
 */
export function riseFrom(anchorY: number, topLimit: number, size = 44, maxTravel = 180): number {
  return Math.max(0, Math.min(maxTravel, anchorY - size / 2 - topLimit))
}
