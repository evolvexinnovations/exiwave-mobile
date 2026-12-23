import * as Speech from 'expo-speech'
import { useAppPrefs, type Lang } from '../../core/prefs/appPrefs'
import { spokenText, SPOKEN_MAX_CHARS } from './spokenText'

/**
 * Exi's voice. One speaker at a time: `speak()` always stops whatever is playing first, so a new
 * answer, a mic tap or a new message never overlaps the previous one. The voice is picked once per
 * app language from the device's installed voices (te-IN / ta-IN / hi-IN / en-IN preferred, then the
 * same language in any region) and remembered in app prefs.
 */
export const SPEECH_LANG: Record<Lang, string> = { en: 'en-IN', te: 'te-IN', ta: 'ta-IN', hi: 'hi-IN' }

let voicesCache: Speech.Voice[] | null = null
let speakingToken = 0

async function voices(): Promise<Speech.Voice[]> {
  if (voicesCache) return voicesCache
  try { voicesCache = await Speech.getAvailableVoicesAsync() } catch { voicesCache = [] }
  return voicesCache
}

function score(v: Speech.Voice, lang: Lang): number {
  const want = SPEECH_LANG[lang]
  const l = (v.language || '').replace('_', '-')
  let s = 0
  if (l.toLowerCase() === want.toLowerCase()) s += 100
  else if (l.toLowerCase().startsWith(lang + '-') || l.toLowerCase() === lang) s += 50
  else return -1
  if (v.quality === Speech.VoiceQuality.Enhanced) s += 10
  // Online-only Google voices are named "...-network"; prefer local ones so Exi talks offline too.
  if (/network/i.test(v.identifier)) s -= 5
  return s
}

/** The best installed voice for the language (cached in prefs; re-validated against the device list). */
export async function pickVoice(lang: Lang): Promise<string | undefined> {
  const list = await voices()
  const saved = useAppPrefs.getState().exiVoices[lang]
  if (saved && list.some((v) => v.identifier === saved)) return saved
  let best: Speech.Voice | null = null
  let bestScore = -1
  for (const v of list) { const sc = score(v, lang); if (sc > bestScore) { best = v; bestScore = sc } }
  if (best) useAppPrefs.getState().setExiVoice(lang, best.identifier)
  return best?.identifier
}

/** Does the device have any voice for this language? (Without one, Android falls back to English.) */
export async function hasVoiceFor(lang: Lang): Promise<boolean> {
  const list = await voices()
  return list.length === 0 || list.some((v) => score(v, lang) >= 0)
}

export function stopSpeaking() {
  speakingToken++
  Speech.stop().catch(() => {})
}

/**
 * Speak `text` (final answers only — never tool or intermediate states). Resolves when playback ends,
 * is stopped, or fails; `onStart` fires when audio actually begins. Long answers are shortened to their first
 * sentences (spokenText.ts) so Exi does not read a page aloud.
 */
export async function speak(text: string, lang: Lang, opts?: { onStart?: () => void; maxChars?: number }): Promise<'done' | 'stopped' | 'error'> {
  stopSpeaking()
  const token = speakingToken
  // 3 Dec: a short spoken version (whole sentences, no links/markdown); the full answer stays on screen.
  const body = spokenText(text, lang, opts?.maxChars ?? SPOKEN_MAX_CHARS)
  if (!body) return 'done'
  const voice = await pickVoice(lang)
  if (token !== speakingToken) return 'stopped'
  return new Promise((resolve) => {
    let settled = false
    const finish = (r: 'done' | 'stopped' | 'error') => { if (!settled) { settled = true; resolve(r) } }
    try {
      Speech.speak(body, {
        language: SPEECH_LANG[lang] ?? 'en-IN',
        voice,
        rate: 1.0,
        pitch: 1.0,
        onStart: () => opts?.onStart?.(),
        onDone: () => finish('done'),
        onStopped: () => finish('stopped'),
        onError: () => finish('error')
      })
    } catch { finish('error') }
    // Safety net: some engines never fire onDone. ~15 chars/sec + slack.
    setTimeout(() => finish('done'), Math.min(120_000, 4000 + body.length * 90))
  })
}

export async function isSpeaking(): Promise<boolean> {
  try { return await Speech.isSpeakingAsync() } catch { return false }
}
