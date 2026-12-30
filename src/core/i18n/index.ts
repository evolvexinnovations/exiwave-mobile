import { useAppPrefs, type Lang } from '../prefs/appPrefs'
import { STRINGS, enStrings, type StringKey } from './strings'

/** Resolve a key for a language, falling back to English then the key itself. */
export function translate(lang: Lang, key: StringKey): string {
  return STRINGS[lang]?.[key] ?? enStrings[key] ?? key
}

/** Hook: returns a `t(key)` bound to the user's chosen language; re-renders on language change. */
export function useT(): (key: StringKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return (key: StringKey) => translate(lang, key)
}

/** The user's current language (for non-component code: stores, services, error builders). */
export function currentLang(): Lang {
  return useAppPrefs.getState().language
}

/** Non-hook `t(key)` for stores, services and thrown errors — reads the language at call time. */
export function tNow(key: StringKey): string {
  return translate(currentLang(), key)
}

/** Fill `{name}`-style placeholders. */
export function fill(s: string, vars: Record<string, string | number>): string {
  return Object.keys(vars).reduce((acc, k) => acc.split(`{${k}}`).join(String(vars[k])), s)
}

/** BCP-47 locale for Intl / toLocale* formatting, so weekday and month names follow the app language. */
const LOCALES: Record<Lang, string> = { en: 'en-IN', te: 'te-IN', ta: 'ta-IN', hi: 'hi-IN' }
export function localeFor(lang: Lang): string {
  return LOCALES[lang] ?? 'en-IN'
}
export function currentLocale(): string {
  return localeFor(currentLang())
}
/** Hook: the Intl locale for the chosen language; re-renders on language change. */
export function useLocale(): string {
  const lang = useAppPrefs((s) => s.language)
  return localeFor(lang)
}

export type { StringKey }
