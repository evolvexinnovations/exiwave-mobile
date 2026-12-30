// Pure (no React Native imports) so tests can load it.

/** Fresh install (nothing stored yet) → now; an update of an existing install → 0 (hide nothing). */
export function installEpochFrom(storedKeys: number, now: number): number {
  return storedKeys === 0 ? now : 0
}

/** Is this (an ISO time) from before the install? Unknown times are kept. */
export function hiddenBeforeInstall(iso: string | null | undefined, epochMs: number): boolean {
  if (!epochMs || !iso) return false
  const t = Date.parse(iso)
  return Number.isFinite(t) && t < epochMs - 60_000
}
