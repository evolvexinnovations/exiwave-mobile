import { apiPost } from '../../core/http/client'
import { newClientMessageId } from '../../core/crypto/envelope'
import { ApiError } from '../../shared/errors'
import { forwardTraceRequest } from './forwardTraceModel'
import { forwardFingerprint } from '../security/sipClient'

/** A refusal from the forward check itself (not from sending), so the app can say exactly why. */
export class ForwardRefused extends Error {
  constructor(readonly cause: ApiError) { super(cause.message) }
  get status(): number | null { return this.cause.status }
}

/** The server refused the forward on purpose (limit reached, account under review): don't send it. */
export function isForwardRefusal(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 429 || e.status === 403)
}

/**
 * Records a forward and returns the origin id to put inside the message; null if it couldn't (a network problem
 * never blocks sending). 4 Dec (EXI-SIP): also sends the message's keyed fingerprint — never its text — and
 * rethrows the server's deliberate refusals so the forward isn't sent.
 */
export async function traceForward(
  msg: Parameters<typeof forwardTraceRequest>[0] & { body: { text?: string } }, myId: string | null | undefined,
  target: { kind: 'direct' | 'group'; id: string }, hops: number
): Promise<string | null> {
  const req = myId ? forwardTraceRequest(msg, myId, target, newClientMessageId(), hops) : null
  if (!req) return null
  const fp = await forwardFingerprint(msg.body.text).catch(() => null)
  try {
    const r = await apiPost<{ originId: string }>('/forwards', fp ? { ...req, ...fp } : req)
    return r?.originId ?? null
  } catch (e) {
    if (isForwardRefusal(e)) throw new ForwardRefused(e as ApiError)
    return null
  }
}
