import type { CallView } from '../../modules/types'
import { callCardsFor, type CallCard } from '../chat/r1116Model'

/**
 * 29 Dec (tester row 71): a call is chat activity too. The newest ended 1:1 call with each person, so their chat
 * moves to the top of the list and shows "Missed video call · 3:40 pm" until a newer message arrives.
 */
export function latestCallsByPeer(calls: readonly CallView[] | undefined, myId: string | null | undefined): Map<string, CallCard> {
  const out = new Map<string, CallCard>()
  if (!calls?.length) return out
  const peers = new Set<string>()
  for (const c of calls) peers.add(c.outgoing ? c.calleeId : c.callerId)
  for (const p of peers) {
    const cards = callCardsFor(calls, p, myId)
    if (cards.length) out.set(p, cards[cards.length - 1])
  }
  return out
}

/** The call to show instead of the last message: only when it is newer than that message (and after a clear). */
export function callPreviewOf(call: CallCard | undefined, lastMessageAt: string | null | undefined, clearedAt?: string): CallCard | null {
  if (!call) return null
  const t = Date.parse(call.at)
  if (!Number.isFinite(t)) return null
  if (clearedAt && Number.isFinite(Date.parse(clearedAt)) && t <= Date.parse(clearedAt)) return null
  if (lastMessageAt && Number.isFinite(Date.parse(lastMessageAt)) && Date.parse(lastMessageAt) >= t) return null
  return call
}

/** Newest activity first (a message or a call), keeping the original order for ties. */
export function byActivity<C extends { kind: string; peerId: string; key: string; lastMessage: { sentAt: string } | null }>(list: C[], calls: Map<string, CallCard>, clearedAt: Record<string, string> = {}): C[] {
  const at = (c: C) => {
    const m = c.lastMessage ? Date.parse(c.lastMessage.sentAt) : 0
    const call = c.kind === 'direct' ? callPreviewOf(calls.get(c.peerId), c.lastMessage?.sentAt, clearedAt[c.key.toLowerCase()]) : null
    return Math.max(Number.isFinite(m) ? m : 0, call ? Date.parse(call.at) : 0)
  }
  return list.map((c, i) => ({ c, i, t: at(c) })).sort((a, b) => b.t - a.t || a.i - b.i).map((x) => x.c)
}
