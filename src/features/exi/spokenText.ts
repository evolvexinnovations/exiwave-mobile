// Pure (no React Native): what Exi says aloud for a reply (3 Dec, owner: "exi replies are not efficient").
//
// The whole answer stays on screen; reading all of it aloud took minutes for long answers and read out
// list numbers, symbols and web links. Exi now says a short version: no links, code or markdown, and at most
// the first few sentences, ending on a sentence boundary, then "The rest is on your screen."

export type SpokenLang = 'en' | 'te' | 'ta' | 'hi'

/** Read aloud for a normal Exi reply (≈ 25–30 seconds of speech). */
export const SPOKEN_MAX_CHARS = 420

const REST_ON_SCREEN: Record<SpokenLang, string> = {
  en: 'The rest is on your screen.',
  te: 'మిగతాది మీ స్క్రీన్‌పై ఉంది.',
  ta: 'மீதமுள்ளவை உங்கள் திரையில் உள்ளன.',
  hi: 'बाकी आपकी स्क्रीन पर है।'
}

/** Markdown, code, links and list markers removed; whitespace folded. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')            // code blocks are not read out
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')       // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')     // [label](url) → label
    .replace(/https?:\/\/\S+/g, ' ')             // bare links
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '')   // list markers at line starts
    .replace(/[*_`#>|~]/g, '')
    .replace(/\s*\n+\s*/g, '. ')                  // a line break is a pause
    .replace(/\.\s*\./g, '.')
    .replace(/([:;,])\./g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .trim()
}

/** Sentence ends: . ! ? । and their spacing (Hindi/Telugu/Tamil use . or ।). */
function sentences(s: string): string[] {
  const out: string[] = []
  const re = /[^.!?।]+[.!?।]+(?=\s|$)|[^.!?।]+$/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) { const v = m[0].trim(); if (v) out.push(v) }
  return out.length ? out : [s]
}

/**
 * The text to speak. Short replies are spoken whole. Longer ones: whole sentences up to `maxChars`
 * (at least the first sentence, itself cut at a word if it is very long), then the "rest is on screen" line
 * when `tellRest` (on for normal replies; off for the tiny status lines the Hey Exi panel speaks).
 */
export function spokenText(text: string, lang: SpokenLang, maxChars = SPOKEN_MAX_CHARS, tellRest = maxChars >= 300): string {
  const clean = cleanForSpeech(text)
  if (clean.length <= maxChars) return clean
  let said = ''
  for (const s of sentences(clean)) {
    const next = said ? `${said} ${s}` : s
    if (next.length > maxChars) break
    said = next
  }
  if (!said) {
    const cut = clean.slice(0, maxChars)
    const sp = cut.lastIndexOf(' ')
    said = (sp > maxChars * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:\s]+$/, '') + '…'
  }
  return tellRest ? `${said} ${REST_ON_SCREEN[lang] ?? REST_ON_SCREEN.en}` : said
}
