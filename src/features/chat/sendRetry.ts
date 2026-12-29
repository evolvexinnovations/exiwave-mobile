import { ApiError } from '../../shared/errors'

/**
 * 5 Dec (owner: "when there is any internet issue, messages, images, videos are skipping" / "after sending many
 * images every image shows failed"). Besides "no connection" (re-sent when the connection is back), a send can
 * fail for a reason that passes by itself: the server says "too many, wait" (429) or is briefly unavailable
 * (500/502/503/504, a timeout behind a proxy). Those are retried on a timer instead of staying "failed".
 * A refusal (blocked, privacy, too large, not a member) is never retried.
 */
export function isTransientSendFailure(e: unknown): boolean {
  if (!(e instanceof ApiError)) return false
  if (e.kind === 'RATE_LIMITED') return true
  return e.kind === 'SERVER' && (e.status === null || e.status === 408 || e.status >= 500)
}

const DELAYS_MS = [20_000, 60_000, 180_000, 600_000]
/** Wait before automatic retry number `attempt` (0-based); null = stop (the user can still tap retry). */
export function transientRetryDelay(attempt: number): number | null {
  return attempt >= 0 && attempt < DELAYS_MS.length ? DELAYS_MS[attempt] : null
}

/**
 * Bookkeeping for one failed message: the wait before its next automatic retry, or null (not temporary, or
 * out of tries — the counter is then forgotten). `attempts` is the caller's map of message id → tries so far.
 */
export function nextTimedRetry(attempts: Map<string, number>, id: string, e: unknown): number | null {
  if (!isTransientSendFailure(e)) { attempts.delete(id); return null }
  const attempt = attempts.get(id) ?? 0
  const wait = transientRetryDelay(attempt)
  if (wait === null) { attempts.delete(id); return null }
  attempts.set(id, attempt + 1)
  return wait
}

