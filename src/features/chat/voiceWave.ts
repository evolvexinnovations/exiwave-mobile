/**
 * Voice-note waveform (pure, unit-tested). While recording, the mic level (dBFS, about −60…0) is sampled
 * ~10×/s; the note carries 28 bars (0–31) inside the encrypted body so every phone draws the same wave.
 */
export const WAVE_BARS = 28

/** dBFS → 0..1 (silence below −55 dB). */
export function dbToLevel(db: number | undefined | null): number {
  if (db == null || !Number.isFinite(db)) return 0
  const x = (Math.max(-55, Math.min(0, db)) + 55) / 55
  return Math.round(x * x * 1000) / 1000 // a little curve so speech stands out from background hiss
}

/** Many samples → `n` bars as integers 0–31 (peak of each slice). */
export function packWaveform(levels: number[], n = WAVE_BARS): number[] {
  if (!levels.length) return []
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * levels.length) / n), b = Math.max(a + 1, Math.floor(((i + 1) * levels.length) / n))
    let peak = 0
    for (let j = a; j < b && j < levels.length; j++) peak = Math.max(peak, levels[j])
    out.push(Math.round(Math.max(0, Math.min(1, peak)) * 31))
  }
  return out
}

/** A received waveform → bar heights 0.15–1 (falls back to null so the caller draws its default). */
export function unpackWaveform(w: unknown): number[] | null {
  if (!Array.isArray(w) || w.length < 4 || w.length > 64) return null
  const bars = w.map((x) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(31, x)) / 31 : 0))
  return bars.map((b) => 0.15 + b * 0.85)
}

/** Recording gesture: up past 70 px locks, left past 100 px cancels (left wins if both). */
export function holdGesture(dx: number, dy: number): 'lock' | 'cancel' | null {
  if (dx < -100) return 'cancel'
  if (dy < -70) return 'lock'
  return null
}
