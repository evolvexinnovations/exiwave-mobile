// Pure helpers (no imports) for settling sends whose answer was lost.
/**
 * 29 Dec: a send that got no answer (timeout, connection dropped mid-request) may still have reached the server.
 * Retrying with the same clientMessageId is safe (the server returns the original), so it is tried again soon —
 * even when the connection never "came back" because it never fully went away. null = stop.
 */
const NET_DELAYS_MS = [5_000, 30_000, 120_000]
export function nextNetworkRetry(attempts: Map<string, number>, id: string): number | null {
  const attempt = attempts.get(id) ?? 0
  if (attempt >= NET_DELAYS_MS.length) { attempts.delete(id); return null }
  attempts.set(id, attempt + 1)
  return NET_DELAYS_MS[attempt]
}

/** Own messages that are still "failed" after a restart and recent enough to settle with one quiet re-send. */
export const STALE_FAILED_MS = 48 * 3600_000
export function staleFailed<T extends { fromMe: boolean; state: string; sentAt: string; body: { fileName?: string; transferId?: string } }>(msgs: T[], now: number): T[] {
  return msgs.filter((m) => m.fromMe && m.state === 'failed' && !(m.body.fileName && !m.body.transferId)
    && now - (Date.parse(m.sentAt) || 0) < STALE_FAILED_MS)
}
