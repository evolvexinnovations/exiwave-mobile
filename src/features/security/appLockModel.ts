/**
 * App lock (WhatsApp "fingerprint lock"): ExiWave asks for the phone's biometrics / screen lock on a
 * cold start and when it comes back from the background after the chosen delay. Pure (unit-tested).
 */
export type AppLockMode = 'off' | 'immediately' | '1m' | '30m'

export const APP_LOCK_MODES: AppLockMode[] = ['off', 'immediately', '1m', '30m']

export const LOCK_DELAY_MS: Record<Exclude<AppLockMode, 'off'>, number> = { immediately: 0, '1m': 60_000, '30m': 30 * 60_000 }

export function isAppLockMode(v: unknown): v is AppLockMode {
  return typeof v === 'string' && (APP_LOCK_MODES as string[]).includes(v)
}

/** Cold start: locked whenever the lock is on. */
export function lockOnColdStart(mode: AppLockMode): boolean {
  return mode !== 'off'
}

/**
 * Coming back to the foreground. `backgroundedAt` = when the app went to the background (null = it
 * never did, e.g. only a system dialog was shown).
 */
export function lockOnResume(mode: AppLockMode, backgroundedAt: number | null, now: number): boolean {
  if (mode === 'off' || backgroundedAt === null) return false
  return now - backgroundedAt >= LOCK_DELAY_MS[mode]
}
