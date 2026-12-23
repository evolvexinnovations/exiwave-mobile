/**
 * Languages people say they speak (profile → "Languages"), shown as small tags under names in the
 * chat list ("EN English"). Pure, so it can be unit-tested. Names are the language's own English
 * name; the code is shown in capitals as the badge.
 */
// 8 Dec (owner): "organise languages list" - this object's key order is what LANGUAGE_CODES (and so
// every picker/chip list below) renders in, and it used to be whatever order someone typed them in.
// English first (the app default), then the Indian languages A-Z, then the rest of the world A-Z, so
// scanning 37 chips for one language is predictable instead of random.
export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  // Indian languages, A-Z by English name.
  as: 'Assamese', bn: 'Bengali', gu: 'Gujarati', hi: 'Hindi', kn: 'Kannada', ml: 'Malayalam', mr: 'Marathi',
  ne: 'Nepali', or: 'Odia', pa: 'Punjabi', sa: 'Sanskrit', si: 'Sinhala', ta: 'Tamil', te: 'Telugu', ur: 'Urdu',
  // Everything else, A-Z by English name.
  ar: 'Arabic', zh: 'Chinese', nl: 'Dutch', fil: 'Filipino', fr: 'French', de: 'German', he: 'Hebrew',
  id: 'Indonesian', it: 'Italian', ja: 'Japanese', ko: 'Korean', ms: 'Malay', fa: 'Persian', pl: 'Polish',
  pt: 'Portuguese', ru: 'Russian', es: 'Spanish', sw: 'Swahili', sv: 'Swedish', th: 'Thai', tr: 'Turkish',
  uk: 'Ukrainian', vi: 'Vietnamese'
}
export const MAX_LANGUAGES = 5
export const LANGUAGE_CODES = Object.keys(LANGUAGE_NAMES)

/** Clean a list from the server or the picker: known-looking codes only, lowercase, unique, at most 5. */
export function normalizeLanguages(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const x of list) {
    const c = typeof x === 'string' ? x.trim().toLowerCase() : ''
    if (/^[a-z]{2,3}$/.test(c) && !out.includes(c)) out.push(c)
    if (out.length >= MAX_LANGUAGES) break
  }
  return out
}

export function languageLabel(code: string): { badge: string; name: string } {
  return { badge: code.toUpperCase().slice(0, 3), name: LANGUAGE_NAMES[code] ?? code.toUpperCase() }
}

/** Toggle a language in a picker, respecting the 5-language cap. */
export function toggleLanguage(list: string[], code: string): string[] {
  if (list.includes(code)) return list.filter((c) => c !== code)
  return list.length >= MAX_LANGUAGES ? list : [...list, code]
}

/** Each language in its own script, so people can also type "తెలుగు" or "हिन्दी" (15 Dec). */
export const LANGUAGE_NATIVE: Record<string, string> = {
  en: 'English', as: 'অসমীয়া', bn: 'বাংলা', gu: 'ગુજરાતી', hi: 'हिन्दी', kn: 'ಕನ್ನಡ', ml: 'മലയാളം', mr: 'मराठी',
  ne: 'नेपाली', or: 'ଓଡ଼ିଆ', pa: 'ਪੰਜਾਬੀ', sa: 'संस्कृतम्', si: 'සිංහල', ta: 'தமிழ்', te: 'తెలుగు', ur: 'اردو',
  ar: 'العربية', zh: '中文', nl: 'Nederlands', fil: 'Filipino', fr: 'Français', de: 'Deutsch', he: 'עברית',
  id: 'Bahasa Indonesia', it: 'Italiano', ja: '日本語', ko: '한국어', ms: 'Bahasa Melayu', fa: 'فارسی', pl: 'Polski',
  pt: 'Português', ru: 'Русский', es: 'Español', sw: 'Kiswahili', sv: 'Svenska', th: 'ไทย', tr: 'Türkçe',
  uk: 'Українська', vi: 'Tiếng Việt'
}

/**
 * 15 Dec (owner): "Languages I speak" is a search box with suggestions. Typing "a" lists the languages that
 * START with "a" first (Arabic, Assamese), then the ones that contain it; the code ("te") and the language's own
 * name ("తెలుగు") match too. Already-picked languages are left out. Empty text = no suggestions.
 */
export function searchLanguages(text: string, exclude: readonly string[] = [], limit = 8): string[] {
  const q = text.trim().toLowerCase()
  if (!q) return []
  const starts: string[] = [], contains: string[] = []
  for (const c of LANGUAGE_CODES) {
    if (exclude.includes(c)) continue
    const name = LANGUAGE_NAMES[c]!.toLowerCase()
    const native = (LANGUAGE_NATIVE[c] ?? '').toLowerCase()
    if (name.startsWith(q) || native.startsWith(q) || c === q) starts.push(c)
    else if (name.includes(q) || native.includes(q)) contains.push(c)
  }
  const byName = (a: string, b: string) => LANGUAGE_NAMES[a]!.localeCompare(LANGUAGE_NAMES[b]!)
  return [...starts.sort(byName), ...contains.sort(byName)].slice(0, limit)
}
