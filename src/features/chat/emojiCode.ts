// Pure emoji helpers (no React Native imports) so they can be unit-tested under node.

/** "1f600", "2764_fe0f", "1f9d1_200d_1f4bb" — the codepoints of a single emoji (CDN naming). */
export function notoCode(emoji: string, keepFe0f = true): string {
  return Array.from(emoji).map((c) => c.codePointAt(0)!).filter((cp) => keepFe0f || cp !== 0xfe0f).map((cp) => cp.toString(16)).join('_')
}

/** True for one emoji (possibly with modifiers/ZWJ) and nothing else — only those are animated. */
export function isSingleEmoji(text: string | undefined): text is string {
  if (!text) return false
  const s = text.trim()
  if (!s || s.length > 16) return false
  return /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}]|‍|️|⃣|[0-9#*])+$/u.test(s) && /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(s)
}
