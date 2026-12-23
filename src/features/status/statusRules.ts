/** Status limits and rules with no app dependencies (unit-tested in test/status.limits.test.ts). */

/**
 * Relay + product limits (the relay caps any blob at 25 MiB including the 16-byte auth tag).
 * TC-151 (30 Nov): status videos up to 60 s. Videos above the relay limit go straight to private storage
 * when the server offers it (statusUploadLimits(), 200 MiB by default) — MAX_VIDEO_BYTES is the fallback.
 */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024 - 64
/**
 * Videos up to this size are encrypted in memory in one piece (as before). Larger ones are read,
 * encrypted and uploaded piece by piece, so the phone's memory use stays the same whatever the size.
 */
export const IN_MEMORY_MAX_BYTES = 48 * 1024 * 1024
export const MAX_VIDEO_SECONDS = 60
export const TEXT_MAX_CHARS = 700
export const CAPTION_MAX_CHARS = 300
/** The counter appears when this many characters (or fewer) are left. */
export const COUNTER_FROM_LEFT = 100
/** Videos are cut to MAX_VIDEO_SECONDS and re-encoded to fit; this is the target video bitrate. */
export const STATUS_VIDEO_BITRATE = 2_500_000
/** Re-encoded videos are scaled so their short side is at most this many pixels (720p). */
export const STATUS_VIDEO_SHORT_SIDE = 720

// ---------------------------------------------------------------- characters (TC-159, 30 Nov)

/**
 * What "a character" is for the status limits: what the person sees as one letter or one emoji — an
 * extended grapheme cluster — the same on every phone (no platform text library is used, so Android,
 * iOS and the web count alike):
 *  - a letter with its vowel signs / accents (Telugu "కి", Hindi "कि", "é") is one;
 *  - an Indic conjunct joined by a virama (Telugu "క్ష", Hindi "क्ष") is one, as in Unicode 15.1 (GB9c);
 *    Tamil's visible pulli is not joined (also as in Unicode);
 *  - emoji with skin tone, ZWJ families/professions (👨‍👩‍👧), flags (🇮🇳), keycaps (1️⃣) and tags are one;
 *  - a line break (also CR LF) is one.
 * Before, the limit counted code points: a Telugu word or a family emoji used several "characters",
 * so the counter disagreed with what people typed.
 */
const VIRAMA = new Set([0x094d, 0x09cd, 0x0acd, 0x0b4d, 0x0c4d, 0x0d4d]) // Devanagari, Bengali, Gujarati, Oriya, Telugu, Malayalam
function isMark(cp: number): boolean { return /\p{M}/u.test(String.fromCodePoint(cp)) }
function isLetter(cp: number): boolean { return /\p{L}/u.test(String.fromCodePoint(cp)) }
function sameIndicBlock(a: number, b: number): boolean { return a >> 7 === b >> 7 }
const isRI = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff
const isEmojiModifier = (cp: number) => cp >= 0x1f3fb && cp <= 0x1f3ff
const isVS = (cp: number) => (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef)
const isTag = (cp: number) => cp >= 0xe0020 && cp <= 0xe007f

export function graphemes(text: string): string[] {
  const out: string[] = []
  const cps = Array.from(text)
  let cur = ''
  let prev = -1
  let riRun = 0
  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i]
    const cp = ch.codePointAt(0)!
    let join = false
    if (cur) {
      if (prev === 0x0d && cp === 0x0a) join = true                                   // CR LF
      else if (prev === 0x0a || prev === 0x0d) join = false
      else if (isMark(cp) || cp === 0x200d || isVS(cp) || isEmojiModifier(cp) || isTag(cp)) join = true
      else if (prev === 0x200d) join = true                                            // ZWJ sequence
      else if (isRI(cp) && isRI(prev) && riRun % 2 === 1) join = true                  // flag = pair of regional indicators
      else if (VIRAMA.has(prev) && isLetter(cp) && sameIndicBlock(prev, cp)) join = true // Indic conjunct
    }
    if (join) cur += ch
    else { if (cur) out.push(cur); cur = ch }
    riRun = isRI(cp) ? (join ? riRun + 1 : 1) : 0
    prev = cp
  }
  if (cur) out.push(cur)
  return out
}

/** Number of characters as the person sees them. */
export function countChars(text: string): number { return graphemes(text).length }

/** The counter's three states: normal, near the limit (warning) and at the limit. */
export type LimitState = 'normal' | 'near' | 'reached'

/**
 * The typing limit for a status text / caption: what's left, the state for the counter and whether the
 * limit was reached (then a message says so).
 */
export function charLimit(text: string, max: number): { count: number; left: number; showCounter: boolean; reached: boolean; state: LimitState } {
  const count = countChars(text)
  const left = Math.max(0, max - count)
  const state: LimitState = left === 0 ? 'reached' : left <= COUNTER_FROM_LEFT ? 'near' : 'normal'
  return { count, left, showCounter: left <= COUNTER_FROM_LEFT, reached: left === 0, state }
}

/** Cuts to the limit by characters (a letter with its signs, a conjunct or an emoji is never split). */
export function clampChars(text: string, max: number): string {
  const g = graphemes(text)
  return g.length <= max ? text : g.slice(0, max).join('')
}

/** Same as clampChars, and says whether anything was cut (pasted text beyond the limit — told, never silent). */
export function clampWithNotice(text: string, max: number): { text: string; cut: boolean } {
  const g = graphemes(text)
  return g.length <= max ? { text, cut: false } : { text: g.slice(0, max).join(''), cut: true }
}

/**
 * Text status font: smaller as the text grows, so even the full 700 characters fit on one screen. Line
 * breaks count too (a status of many short lines needs the small size as much as one long paragraph).
 */
export function statusTextSize(len: number, lines = 1): { fontSize: number; lineHeight: number } {
  const weight = Math.max(len, lines * 28)
  if (weight > 500) return { fontSize: 16, lineHeight: 22 }
  if (weight > 300) return { fontSize: 18, lineHeight: 25 }
  if (weight > 120) return { fontSize: 22, lineHeight: 30 }
  if (weight > 50) return { fontSize: 28, lineHeight: 36 }
  return { fontSize: 34, lineHeight: 42 }
}

/** Font for a status text, from the text itself (characters and line breaks). */
export function statusTextSizeFor(text: string): { fontSize: number; lineHeight: number } {
  return statusTextSize(countChars(text), text.split('\n').length)
}

/** Does this video need cutting / shrinking before it can be a status? */
export function videoNeedsPreparing(durationMs: number | null | undefined, bytes: number | null | undefined, maxBytes: number = MAX_VIDEO_BYTES): boolean {
  return (durationMs != null && durationMs > (MAX_VIDEO_SECONDS + 0.5) * 1000) || (bytes != null && bytes > maxBytes)
}

/** Upload progress as the person reads it: "Uploading 42%" (never above 100 or below 0). */
export function uploadPercent(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0
  return Math.max(0, Math.min(100, Math.round(fraction * 100)))
}

/** Still showing (not past its 24 h expiry): a cached list must never ring for an expired status. */
export function isActive(expiresAt: string, now = Date.now()): boolean {
  const t = Date.parse(expiresAt)
  return Number.isNaN(t) || t > now
}

