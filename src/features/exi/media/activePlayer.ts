import { useSyncExternalStore } from 'react'

/**
 * Only one in-chat player plays at a time: opening one closes the others. Also remembers which fresh
 * "play …" results should start by themselves (the person just asked for that song).
 * Plain module state (no store library), touched only from functions.
 */
let active: string | null = null
const listeners = new Set<() => void>()
let autoplay: WeakSet<object> | null = null

export function setActivePlayer(key: string | null): void {
  if (active === key) return
  active = key
  listeners.forEach((l) => { try { l() } catch { /* ignore */ } })
}
export function closePlayerIfActive(key: string): void { if (active === key) setActivePlayer(null) }
function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } }
const snapshot = () => active
export function useActivePlayer(): string | null { return useSyncExternalStore(subscribe, snapshot, snapshot) }

/** Mark an Exi result (object identity) so its player card starts playing when it appears. */
export function markAutoplay(result: object): void {
  if (!autoplay) autoplay = new WeakSet()
  autoplay.add(result)
}
/** True once for a marked result. */
export function takeAutoplay(result: object): boolean {
  if (!autoplay || !autoplay.has(result)) return false
  autoplay.delete(result)
  return true
}
