/**
 * 18 Dec (owner: "single tick, no notification at all" — and nothing after a reinstall): the server only pushes to a
 * device that has told it its push token. That used to happen ONCE, when the app started; if it failed (no network
 * yet, Firebase still starting right after an install) the phone got no pushes at all until ExiWave was restarted.
 * Now the app remembers which device + token the server has confirmed and registers again whenever that doesn't
 * match, after failures (with growing waits) and every so often anyway.
 */
export const PUSH_REG_KEY = 'exi.push.registered'
export const PUSH_REFRESH_MS = 12 * 60 * 60 * 1000
export const PUSH_RETRY_MS = [5_000, 15_000, 45_000, 120_000, 300_000]

export type PushReg = { deviceId: string; token: string; at: number }

export function parseReg(raw: string | null | undefined): PushReg | null {
  if (!raw) return null
  try {
    const r = JSON.parse(raw) as Partial<PushReg>
    return typeof r.deviceId === 'string' && typeof r.token === 'string' && typeof r.at === 'number' ? { deviceId: r.deviceId, token: r.token, at: r.at } : null
  } catch { return null }
}

/** Must this phone (re)send its push token to the server now? */
export function needsPushRegistration(saved: PushReg | null, deviceId: string | null | undefined, token: string | null | undefined, now: number): boolean {
  if (!saved) return true
  if (deviceId && saved.deviceId !== deviceId) return true
  if (token && saved.token !== token) return true
  return now - saved.at >= PUSH_REFRESH_MS
}

/** Wait before retry number `attempt` (0-based); null = stop until the next foreground. */
export function retryDelay(attempt: number): number | null {
  return attempt < PUSH_RETRY_MS.length ? PUSH_RETRY_MS[attempt] : null
}
