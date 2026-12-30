// Per-conversation message numbers for this app session (see convSeqModel.ts). 23 Dec, delivery reliability.
import type { InboundEnvelope, ResyncResponse } from '../../modules/types'
import { gaps, isNew, note, settleUpTo, type Gap, type SeqState } from './convSeqModel'

let state: SeqState = {}

/** A message arrived on this phone (sync, resync). */
export function noteEnvelopes(envs: readonly InboundEnvelope[]): void {
  for (const e of envs) state = note(state, e.conversationKey, e.convSeq)
}

/** This phone sent a message (the send's result carries its number). */
export function noteSent(key: string | null | undefined, seq: number | null | undefined): void {
  state = note(state, key, seq)
}

export function pendingGaps(max = 5): Gap[] {
  return gaps(state, max)
}

/**
 * Apply one resync page: returns only the envelopes this phone hasn't seen (a control such as a vote must never be
 * applied twice), records them and this phone's own sends, and — on the last page — settles everything up to the
 * conversation's newest number (what didn't come back was never meant for this phone, or has expired).
 */
export function applyResync(key: string, res: ResyncResponse): InboundEnvelope[] {
  const fresh = res.envelopes.filter((e) => isNew(state, e.conversationKey ?? key, e.convSeq))
  for (const n of res.ownSeqs ?? []) state = note(state, key, n)
  noteEnvelopes(fresh)
  if (!res.hasMore) state = settleUpTo(state, key, res.latestSeq)
  return fresh
}

/** Tests / sign-out. */
export function resetConvSeq(): void {
  state = {}
}
