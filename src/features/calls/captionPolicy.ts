// Pure live-caption / translated-audio rules (no React Native) so they are unit-tested.

export type CaptionMode = 'off' | 'original' | 'translated' | 'both'
/** What the listener hears: the original voice (default), the spoken translation (original ducked), or both. */
export type AudioMode = 'original' | 'translated' | 'mixed'

export type CaptionLangCode = 'en' | 'te' | 'ta' | 'hi' | 'kn' | 'ml' | 'mr' | 'bn' | 'gu' | 'pa'

/**
 * Capability registry. Speech-to-text runs on the SPEAKER's phone (Android speech service), translation
 * on ExiWave's server (text only), text-to-speech on the LISTENER's phone. Whether a given phone actually
 * has the recogniser / voice installed is checked at runtime (see callLanguages.ts); this table is the
 * upper bound we offer.
 */
export const CAPTION_LANGS: { code: CaptionLangCode; name: string; locale: string; translate: boolean }[] = [
  { code: 'en', name: 'English', locale: 'en-IN', translate: true },
  { code: 'te', name: 'తెలుగు', locale: 'te-IN', translate: true },
  { code: 'ta', name: 'தமிழ்', locale: 'ta-IN', translate: true },
  { code: 'hi', name: 'हिन्दी', locale: 'hi-IN', translate: true },
  { code: 'kn', name: 'ಕನ್ನಡ', locale: 'kn-IN', translate: true },
  { code: 'ml', name: 'മലയാളം', locale: 'ml-IN', translate: true },
  { code: 'mr', name: 'मराठी', locale: 'mr-IN', translate: true },
  { code: 'bn', name: 'বাংলা', locale: 'bn-IN', translate: true },
  { code: 'gu', name: 'ગુજરાતી', locale: 'gu-IN', translate: true },
  { code: 'pa', name: 'ਪੰਜਾਬੀ', locale: 'pa-IN', translate: true }
]

export function langName(code: string): string { return CAPTION_LANGS.find((l) => l.code === code)?.name ?? code }
export function localeOf(code: string): string { return CAPTION_LANGS.find((l) => l.code === code)?.locale ?? code } // never English in place of another language (TC-127)

/** Does this final segment need the translation service? */
export function needsTranslation(mode: CaptionMode, audio: AudioMode, sourceLang: string, target: string): boolean {
  if (sourceLang === target) return false
  return mode === 'translated' || mode === 'both' || audio !== 'original'
}

/** Volume of the other person's ORIGINAL voice on the listener's phone (never changes what they send). */
export function remoteVolumeFor(audio: AudioMode, translationActive: boolean): number {
  if (!translationActive) return 1
  return audio === 'translated' ? 0.15 : audio === 'mixed' ? 0.6 : 1
}

// ---------------------------------------------------------------- caption log

export type Segment = { seq: number; text: string; lang: string; final: boolean; at: number; translated?: string; trState?: 'pending' | 'delayed' | 'done' | 'unavailable' }

/** Upsert a segment by seq: partials replace the provisional text; a final closes it. Keeps the last `keep` segments. */
export function upsertSegment(list: Segment[], seg: Omit<Segment, 'translated' | 'trState'>, keep = 6): Segment[] {
  const i = list.findIndex((s) => s.seq === seg.seq)
  if (i >= 0) {
    if (list[i].final && !seg.final) return list // a late partial never reopens a final segment
    // Keeps when the line started (`at`), so both people's lines stay in the order they were said.
    const next = list.slice(); next[i] = { ...list[i], ...seg, at: list[i].at }; return next
  }
  return [...list, seg].sort((a, b) => a.seq - b.seq).slice(-keep)
}

/** One line in the captions band: the other person's words or mine. */
export type CaptionLine = { key: string; who: 'me' | 'peer'; seg: Segment }

/**
 * The conversation as captions: the other person's lines and mine, in the order they were said,
 * newest last, at most `keep` lines.
 */
export function conversationLines(peer: Segment[], mine: Segment[], keep = 3): CaptionLine[] {
  const all: CaptionLine[] = [
    ...peer.map((seg) => ({ key: `p${seg.seq}`, who: 'peer' as const, seg })),
    ...mine.map((seg) => ({ key: `m${seg.seq}`, who: 'me' as const, seg }))
  ]
  all.sort((a, b) => a.seg.at - b.seg.at || (a.who === b.who ? a.seg.seq - b.seg.seq : 0))
  return all.slice(-keep)
}

/**
 * Speech recogniser errors that just mean "nothing heard / start again" — not a failure. Android also
 * reports a busy or briefly unavailable recogniser while the call holds the microphone; that is retried.
 */
export function benignSpeechError(code: string | undefined): boolean {
  return code === 'no-speech' || code === 'speech-timeout' || code === 'aborted' || code === 'busy' || code === 'client'
}

export function patchSegment(list: Segment[], seq: number, patch: Partial<Segment>): Segment[] {
  return list.map((s) => (s.seq === seq ? { ...s, ...patch } : s))
}

// ---------------------------------------------------------------- spoken translation queue

/**
 * Sequential speech for translated segments: one at a time, never the same segment twice, and stale
 * ones (the conversation has moved on) are dropped instead of being read out late.
 */
export class SpeechQueue {
  private pending: { seq: number; text: string; at: number }[] = []
  private spoken = new Set<number>()
  constructor(private readonly maxAgeMs = 8000, private readonly maxPending = 2) {}

  push(seq: number, text: string, at: number) {
    if (this.spoken.has(seq) || this.pending.some((p) => p.seq === seq) || !text.trim()) return
    this.pending.push({ seq, text, at })
    this.pending.sort((a, b) => a.seq - b.seq)
    while (this.pending.length > this.maxPending) this.pending.shift() // keep only the newest
  }
  /** Next segment to speak now, or null. Marks it spoken. */
  next(now: number): { seq: number; text: string } | null {
    this.pending = this.pending.filter((p) => now - p.at <= this.maxAgeMs)
    const p = this.pending.shift()
    if (!p) return null
    this.spoken.add(p.seq)
    return { seq: p.seq, text: p.text }
  }
  clear() { this.pending = [] }
  get size() { return this.pending.length }
}

// ---------------------------------------------------------------- recognition language plan (TC-127, 30 Nov)

/**
 * Why captions worked only in English: the phone's speech service is asked in two different ways.
 *  - The language check asked the ON-DEVICE recogniser, which on most phones only has English offline
 *    → Telugu / Hindi were reported "not available" although Google's online recogniser handles them.
 *  - "continuous" recognition on Android 13+ feeds the microphone through a segmented session (+ automatic
 *    punctuation) that only the on-device models serve → for other languages it failed with errors the
 *    caption loop treated as harmless and silently restarted, so nothing ever appeared.
 * Now: support is checked against the recogniser actually used (on-device + online), continuous +
 * punctuation only where the language is installed on the phone, otherwise the classic online mode that
 * restarts after each sentence. A language that really isn't available is said so — never English instead.
 */
export function supportsLang(list: string[] | null | undefined, lang: string): boolean | null {
  if (!list) return null
  if (list.length === 0) return null            // the service couldn't tell: try and report honestly
  const loc = localeOf(lang).toLowerCase()
  const want = lang.toLowerCase()
  return list.some((l) => { const x = l.toLowerCase().replace('_', '-'); return x === loc || x.split('-')[0] === want })
}

export type SttPlan = { locale: string; continuous: boolean; punctuation: boolean }
/** How to run the recogniser for this language. `onDevice` = languages installed for offline use (null = unknown). */
export function sttPlan(lang: string, onDevice: string[] | null | undefined, sdk: number, forceClassic = false): SttPlan {
  const locale = localeOf(lang)
  const installed = !!onDevice && onDevice.length > 0 && supportsLang(onDevice, lang) === true
  const continuous = !forceClassic && sdk >= 33 && installed
  return { locale, continuous, punctuation: continuous }
}

/** What a recogniser error means for captions. */
export function sttErrorAction(code: string | undefined, wasContinuous: boolean): 'ignore' | 'classic' | 'unsupported' | 'count' {
  if (code === 'language-not-supported') return wasContinuous ? 'classic' : 'unsupported'
  if (benignSpeechError(code)) return 'ignore'
  return 'count'
}
