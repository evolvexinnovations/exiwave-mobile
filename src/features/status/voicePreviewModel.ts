/** 15 Dec (TC7): pure helpers for the voice-status preview player (unit-tested). */
export const SPEEDS = [1, 1.5, 2] as const

/** 1 → 1.5 → 2 → 1 … */
export function nextSpeed(cur: number): number {
  const i = SPEEDS.findIndex((s) => Math.abs(s - cur) < 0.01)
  return SPEEDS[(i + 1) % SPEEDS.length]!
}

/** "1.0×", "1.5×", "2.0×" */
export function speedLabel(x: number): string { return `${x.toFixed(1)}×` }

/** mm:ss for a number of seconds (never negative, never NaN). */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** Where a tap/drag at x on a track of `width` points lands, in seconds (clamped to the recording). */
export function seekTarget(x: number, width: number, durationSec: number): number {
  if (!(width > 0) || !(durationSec > 0)) return 0
  return Math.min(durationSec, Math.max(0, (x / width) * durationSec))
}
