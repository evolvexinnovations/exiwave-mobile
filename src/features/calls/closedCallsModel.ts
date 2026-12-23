// Pure (no React Native imports) so tests can load it.

export type ClosedCallNeed = 'battery' | 'overlay' | 'fullScreen'

/**
 * What calls need to show like WhatsApp's: battery (ring with ExiWave closed), overlay ("Display over other apps":
 * the call screen opens by itself while the phone is in use, 18 Dec), fullScreen (Android 14+: the call screen
 * over the lock screen).
 */
export interface ClosedCallFacts { battery: boolean; overlay?: boolean; fullScreen: boolean }

const ORDER: ClosedCallNeed[] = ['battery', 'overlay', 'fullScreen']

/** Pure: the first thing still missing that hasn't been asked for yet (null = nothing to ask). */
export function closedCallsNeed(f: ClosedCallFacts, asked: ReadonlySet<ClosedCallNeed> = new Set()): ClosedCallNeed | null {
  for (const k of ORDER) if (f[k] === false && !asked.has(k)) return k
  return null
}
