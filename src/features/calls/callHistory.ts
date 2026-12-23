import type { CallView } from '../../modules/types'

/** End reasons where the callee never picked up. DECLINED is included: the call was not answered. */
const UNANSWERED = new Set(['CANCELLED', 'TIMEOUT', 'BUSY', 'FAILED', 'DECLINED'])

/** An incoming 1:1 call I did not answer (WhatsApp "missed call"). */
export function isMissedCall(c: Pick<CallView, 'outgoing' | 'endReason' | 'acceptedAt' | 'connectedAt' | 'state'>): boolean {
  if (c.outgoing) return false
  if (c.endReason && UNANSWERED.has(c.endReason)) return true
  // Ended without ever being accepted (e.g. the caller hung up while it was still ringing on an older server).
  return c.state === 'ENDED' && !c.acceptedAt && !c.connectedAt
}

/** Consecutive missed calls from the same person collapse into one row with a count, newest first. */
export function groupMissed<T extends Pick<CallView, 'id' | 'callerId' | 'calleeId' | 'media' | 'createdAt'>>(calls: T[], myId: string | null | undefined): { call: T; count: number; ids: string[] }[] {
  // ids: every call in the row (3 Dec — Call info lists each one's date and time, not just the newest).
  const out: { call: T; count: number; ids: string[] }[] = []
  for (const c of calls) {
    const peer = c.callerId === myId ? c.calleeId : c.callerId
    const prev = out[out.length - 1]
    const prevPeer = prev ? (prev.call.callerId === myId ? prev.call.calleeId : prev.call.callerId) : null
    if (prev && prevPeer === peer && prev.call.media === c.media) { prev.count++; prev.ids.push(c.id) }
    else out.push({ call: c, count: 1, ids: [c.id] })
  }
  return out
}
