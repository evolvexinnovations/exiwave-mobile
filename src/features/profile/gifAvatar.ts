// 23 Dec (owner mockup "GIF ▶"): animated GIF profile photos. Pure helpers + the few words they need.
import { useCallback } from 'react'
import { useAppPrefs } from '../../core/prefs/appPrefs'

/** The server keeps an animated GIF up to 2 MB (still photos: 1 MB). */
export const GIF_MAX_BYTES = 2 * 1024 * 1024

/** A picked file that is a GIF (by type, or by name when the picker gives no type). Cropping would flatten it. */
export function isGifAsset(a: { mimeType?: string | null; uri?: string | null; fileName?: string | null }): boolean {
  if (a.mimeType) return a.mimeType.toLowerCase() === 'image/gif'
  return /\.gif$/i.test(a.fileName ?? '') || /\.gif(\?|$)/i.test(a.uri ?? '')
}

const S = {
  en: { 'gif.tooBig': 'Animated GIF photos must be under 2 MB.', 'gif.badge': 'Animated GIF' },
  te: { 'gif.tooBig': 'GIF ఫోటో 2 MB కంటే తక్కువ ఉండాలి.', 'gif.badge': 'కదిలే GIF' },
  ta: { 'gif.tooBig': 'GIF படம் 2 MB-க்குள் இருக்க வேண்டும்.', 'gif.badge': 'அசையும் GIF' },
  hi: { 'gif.tooBig': 'GIF फ़ोटो 2 MB से कम होनी चाहिए।', 'gif.badge': 'चलती GIF' },
} as const
export type GifKey = keyof typeof S.en

export function gifTranslate(lang: string | null | undefined, k: GifKey): string {
  const table = (S as Record<string, Record<GifKey, string>>)[lang ?? 'en'] ?? S.en
  return table[k] ?? S.en[k]
}
export function useGifT(): (k: GifKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: GifKey) => gifTranslate(lang, k), [lang])
}
