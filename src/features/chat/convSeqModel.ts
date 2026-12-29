// Pure (no React Native): per-conversation message numbers (23 Dec, delivery reliability).
//
// The server numbers every chat message 1, 2, 3 ... per conversation (conversationKey + convSeq). The phone
// remembers, per conversation, the highest number it has with nothing missing below it (`upTo`) and any numbers
// it has seen above that (`above`). A number in between that never arrived is a gap: the phone asks the server
// for that conversation again (GET /messages/resync) instead of trusting that nothing was lost.
//
// Start point: the first number seen in this app session (older history isn't chased).

export type SeqEntry = { upTo: number; above: number[] }
export type SeqState = Record<string, SeqEntry>
export type Gap = { key: string; after: number }

const MAX_ABOVE = 500

function absorb(e: SeqEntry): SeqEntry {
  let upTo = e.upTo
  const rest = [...new Set(e.above)].filter((n) => n > upTo).sort((a, b) => a - b)
  while (rest.length && rest[0] === upTo + 1) { upTo++; rest.shift() }
  return { upTo, above: rest.slice(-MAX_ABOVE) }
}

/** Record that message `seq` of conversation `key` is here (received, or sent by this phone). */
export function note(state: SeqState, key: string | null | undefined, seq: number | null | undefined): SeqState {
  if (!key || typeof seq !== 'number' || !Number.isFinite(seq) || seq < 1) return state
  const e = state[key]
  if (!e) return { ...state, [key]: { upTo: seq, above: [] } }
  if (seq <= e.upTo || e.above.includes(seq)) return state
  return { ...state, [key]: absorb({ upTo: e.upTo, above: [...e.above, seq] }) }
}

/** Is `seq` one this phone hasn't seen yet? (Unknown conversation: yes.) */
export function isNew(state: SeqState, key: string | null | undefined, seq: number | null | undefined): boolean {
  if (!key || typeof seq !== 'number') return true
  const e = state[key]
  if (!e) return true
  return seq > e.upTo && !e.above.includes(seq)
}

/** Conversations with a hole, oldest hole first per conversation; at most `max` per round. */
export function gaps(state: SeqState, max = 5): Gap[] {
  return Object.entries(state).filter(([, e]) => e.above.length > 0).slice(0, max).map(([key, e]) => ({ key, after: e.upTo }))
}

/** The server said it has nothing more for this phone up to `n`: those numbers are settled (not meant for it / expired). */
export function settleUpTo(state: SeqState, key: string, n: number): SeqState {
  const e = state[key]
  if (!e || n <= e.upTo) return state
  return { ...state, [key]: absorb({ upTo: n, above: e.above }) }
}
