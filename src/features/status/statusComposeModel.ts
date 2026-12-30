/** Pure helpers for the status composer (23 Nov round; tested in test/r1123-editor.test.ts). */

/**
 * Where to scroll the text-status box so the line being typed stays above the keyboard (rows 34–36). The box grows
 * with the text inside a scroll view that ends at the keyboard. null = everything fits, no scrolling.
 */
export function caretScrollY(a: { textLength: number; caret: number; contentHeight: number; viewport: number; lineHeight: number; fraction?: number }): number | null {
  if (a.viewport <= 0 || a.contentHeight <= a.viewport) return null
  const max = a.contentHeight - a.viewport
  if (a.textLength <= 0 || a.caret >= a.textLength) return max
  // TC-348: `fraction` (caretFraction) counts lines as they are drawn — an empty line is a whole line, not one letter.
  const f = a.fraction != null && Number.isFinite(a.fraction) ? Math.min(1, Math.max(0, a.fraction)) : Math.max(0, a.caret) / a.textLength
  const caretY = a.contentHeight * f
  return Math.min(max, Math.max(0, Math.round(caretY + a.lineHeight * 1.5 - a.viewport)))
}

/** A steady, song-specific 28-bar waveform for a music status (0–31, like voice statuses). */
export function musicWave(name: string): number[] {
  let h = 2166136261
  for (const ch of name || 'music') { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0 }
  const out: number[] = []
  for (let i = 0; i < 28; i++) {
    h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0
    out.push(8 + (h % 22))
  }
  return out
}

/** The person just typed "@" at the start of a word in the caption → open the mention picker (row 110). */
export function endsWithNewMention(prev: string, next: string): boolean {
  if (next.length !== prev.length + 1 || !next.endsWith('@')) return false
  return next.length === 1 || /\s/.test(next[next.length - 2])
}

/**
 * Must a status video be re-made before upload? Yes when edited, longer than the limit, bigger than the relay
 * allows, or (HD off) larger than 720p. Otherwise the original file goes as it is.
 */
export function statusVideoNeedsExport(v: { edited: boolean; durationMs: number; size: number; hd: boolean; width: number; height: number; maxMs: number; maxBytes: number }): boolean {
  if (v.edited) return true
  if (v.durationMs > v.maxMs + 500) return true
  if (v.size > v.maxBytes) return true
  if (!v.hd && Math.min(v.width, v.height) > 720) return true
  return false
}

/**
 * TC-348: how far down the text the cursor is (0…1), by drawn lines: each paragraph takes at least one line
 * (consecutive newlines are empty lines), long ones wrap every `charsPerLine` characters. Letters are counted as
 * the person sees them (emoji, Telugu / Hindi clusters are one each, not their UTF-16 code units).
 */
export function caretFraction(text: string, caret: number, charsPerLine: number): number {
  const cpl = Math.max(4, Math.floor(charsPerLine) || 4)
  const lines = (s: string) => s.split('\n').reduce((n, p) => n + Math.max(1, Math.ceil([...p].length / cpl)), 0)
  const total = lines(text)
  if (total <= 0) return 1
  const before = text.slice(0, Math.max(0, Math.min(text.length, caret)))
  // The cursor's own line counts as reached (its bottom must be visible).
  return Math.min(1, lines(before) / total)
}
