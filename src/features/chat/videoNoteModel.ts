// Pure (no React Native): video-note recording quality, size estimate and limit feedback (TC-245).
//
// Root cause of "a 15 s note is over 25 MB": the camera recorded at its default (often 1080p, 12–20 Mbit/s) —
// far more than a 210 px round bubble needs. Recording now uses a fixed, modest quality, so a 60 s note fits the
// limit with room to spare, and the person sees the size while recording and before sending.

export type NoteQuality = 'standard' | 'high'

/** Camera settings per quality. Audio is AAC from the camera (about 128 kbit/s). */
export const NOTE_QUALITY: Record<NoteQuality, { videoQuality: '480p' | '720p'; videoBitrate: number }> = {
  standard: { videoQuality: '480p', videoBitrate: 1_200_000 },
  high: { videoQuality: '720p', videoBitrate: 2_500_000 }
}
export const AUDIO_BITRATE = 128_000
/** Container overhead (MP4 boxes) as a share of the payload. */
const OVERHEAD = 1.03

/** Expected bytes after `ms` of recording at this quality (shown live as "≈ 2.1 MB"). */
export function estimateBytes(ms: number, q: NoteQuality): number {
  const secs = Math.max(0, ms) / 1000
  return Math.round(((NOTE_QUALITY[q].videoBitrate + AUDIO_BITRATE) / 8) * secs * OVERHEAD)
}

/** The longest note (ms) that fits `maxBytes` at this quality — at most `capMs`. */
export function maxDurationFor(maxBytes: number, q: NoteQuality, capMs: number): number {
  const perMs = ((NOTE_QUALITY[q].videoBitrate + AUDIO_BITRATE) / 8 / 1000) * OVERHEAD
  return Math.max(1000, Math.min(capMs, Math.floor((maxBytes * 0.97) / perMs)))
}

export type SizeState = 'ok' | 'near' | 'over'
/** 'near' from 85 % of the limit (amber), 'over' above it (red, Send off). */
export function sizeState(bytes: number, maxBytes: number): SizeState {
  if (bytes > maxBytes) return 'over'
  if (bytes >= maxBytes * 0.85) return 'near'
  return 'ok'
}

/** "8.4 MB", "640 KB" — one decimal for MB like the rest of the app; MB = 1024 × 1024 bytes. */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  const mb = bytes / (1024 * 1024)
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`
}

/** "00:15" */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** What the review screen offers for a finished recording. */
export function reviewActions(bytes: number, maxBytes: number, canCompress: boolean): { send: boolean; compress: boolean } {
  const over = bytes > maxBytes
  return { send: !over && bytes > 0, compress: over && canCompress }
}

/** Settings for "Make it smaller": 480 px square-ish, low bitrate (keeps the sound). */
export const COMPRESS = { shortSide: 480, bitrate: 900_000 } as const
