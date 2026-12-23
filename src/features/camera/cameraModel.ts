/** Pure helpers for the in-app camera (no React Native — tested in test/qa1109-misc.test.ts). */

export type CamFlash = 'off' | 'on' | 'auto'
export type CamKind = 'image' | 'video'

/** Flash button cycles off → auto → on → off. In video mode it's a torch: off ↔ on. */
export function nextFlash(f: CamFlash, kind: CamKind): CamFlash {
  if (kind === 'video') return f === 'off' ? 'on' : 'off'
  return f === 'off' ? 'auto' : f === 'auto' ? 'on' : 'off'
}

export function flashIcon(f: CamFlash): 'flash-off' | 'flash' | 'flash-outline' {
  return f === 'off' ? 'flash-off' : f === 'on' ? 'flash' : 'flash-outline'
}

/** "0:07 / 0:30" while recording. */
export function recordingLabel(elapsedMs: number, maxSeconds: number): string {
  const s = Math.max(0, Math.min(maxSeconds, Math.floor(elapsedMs / 1000)))
  const mm = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
  return `${mm(s)} / ${mm(maxSeconds)}`
}

/** Progress ring/bar fraction while recording, 0..1. */
export function recordingProgress(elapsedMs: number, maxSeconds: number): number {
  if (maxSeconds <= 0) return 1
  return Math.max(0, Math.min(1, elapsedMs / (maxSeconds * 1000)))
}

/** Very short clips are almost always an accidental tap. */
export const MIN_VIDEO_MS = 700

/**
 * 21 Dec (tester row 6): pinch-to-zoom. expo-camera's `zoom` runs 0 (none) … 1 (the lens's maximum). Spreading
 * two fingers to twice their starting distance adds half the range; pinching in takes it back. Clamped 0..1.
 */
export function pinchZoom(startZoom: number, startDistance: number, distance: number): number {
  if (!(startDistance > 0) || !(distance > 0)) return clamp01(startZoom)
  return clamp01(startZoom + (distance / startDistance - 1) * 0.5)
}
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0)

/** "1.0×" … "8.0×" for the zoom pill (approximate: most phones reach about 8× digital at zoom 1). */
export function zoomLabel(zoom: number): string {
  return `${(1 + clamp01(zoom) * 7).toFixed(1)}×`
}
