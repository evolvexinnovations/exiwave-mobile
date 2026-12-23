import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { timerText } from './r1123Model'
import { rChat23Now } from '../../core/i18n/extra/r1123Chat'

/**
 * Per-conversation, on-device preferences (WhatsApp-style): pinned chats float to the top of the
 * list, muted chats stay silent (no banner/sound) until `mutedUntil`, favorites feed the
 * Favorites filter. Keyed by conversation key ("direct:<userId>" / "group:<groupId>").
 */
interface ChatPrefsState {
  pinned: string[]                 // in pin order (first = top)
  mutedUntil: Record<string, number> // epoch ms; Number.POSITIVE_INFINITY stored as -1 (= always)
  favorites: string[]
  /** Disappearing-message timer per conversation, in seconds (absent/0 = off). Synced via a 'timer' control message. */
  disappearing: Record<string, number>
  /** Chat lock: these conversations need biometrics/PIN to open and hide previews. */
  locked: string[]
  /** Advanced chat privacy (contract §5) is on for these chats. Synced via a 'chatprivacy' control. */
  advancedPrivacy: string[]
  /** Privacy → Default message timer: new chats start with this disappearing timer (seconds, 0 = off). */
  defaultTimer: number
  /** Privacy → Link previews: when off, no preview is built for links you send. */
  linkPreviews: boolean
  setAdvancedPrivacy: (key: string, on: boolean) => void
  setDefaultTimer: (seconds: number) => void
  setLinkPreviews: (on: boolean) => void
  setDisappearing: (key: string, ttlSeconds: number) => void
  toggleLock: (key: string) => void
  togglePin: (key: string) => void
  mute: (key: string, hours: number | 'always') => void
  unmute: (key: string) => void
  toggleFavorite: (key: string) => void
  forget: (key: string) => void
}

export const MAX_PINS = 3

export const useChatPrefs = create<ChatPrefsState>()(
  persist(
    (set, get) => ({
      pinned: [],
      mutedUntil: {},
      favorites: [],
      disappearing: {},
      locked: [],
      advancedPrivacy: [],
      defaultTimer: 0,
      linkPreviews: true,
      setAdvancedPrivacy: (key, on) => set((s) => ({ advancedPrivacy: on ? (s.advancedPrivacy.includes(key) ? s.advancedPrivacy : [...s.advancedPrivacy, key]) : s.advancedPrivacy.filter((k) => k !== key) })),
      setDefaultTimer: (seconds) => set({ defaultTimer: seconds > 0 ? seconds : 0 }),
      setLinkPreviews: (linkPreviews) => set({ linkPreviews }),
      setDisappearing: (key, ttl) => set((s) => { const d = { ...s.disappearing }; if (ttl > 0) d[key] = ttl; else delete d[key]; return { disappearing: d } }),
      toggleLock: (key) => set((s) => ({ locked: s.locked.includes(key) ? s.locked.filter((k) => k !== key) : [...s.locked, key] })),
      togglePin: (key) => set((s) => ({ pinned: s.pinned.includes(key) ? s.pinned.filter((k) => k !== key) : [key, ...s.pinned].slice(0, MAX_PINS) })),
      mute: (key, hours) => set((s) => ({ mutedUntil: { ...s.mutedUntil, [key]: hours === 'always' ? -1 : Date.now() + hours * 3_600_000 } })),
      unmute: (key) => set((s) => { const m = { ...s.mutedUntil }; delete m[key]; return { mutedUntil: m } }),
      toggleFavorite: (key) => set((s) => ({ favorites: s.favorites.includes(key) ? s.favorites.filter((k) => k !== key) : [...s.favorites, key] })),
      forget: (key) => { get().unmute(key); set((s) => ({ pinned: s.pinned.filter((k) => k !== key), favorites: s.favorites.filter((k) => k !== key), locked: s.locked.filter((k) => k !== key) })) }
    }),
    { name: 'exiwave-chat-prefs', storage: createJSONStorage(() => AsyncStorage) }
  )
)

export function isMuted(key: string, now = Date.now()): boolean {
  const u = useChatPrefs.getState().mutedUntil[key]
  if (u === undefined) return false
  return u === -1 || u > now
}

/** Is Advanced chat privacy on for this chat? (Export, auto-download, gallery and Exi features are off.) */
export function isAdvancedPrivacy(key: string | null | undefined): boolean {
  return !!key && useChatPrefs.getState().advancedPrivacy.includes(key)
}
export function useAdvancedPrivacy(key: string): boolean {
  return useChatPrefs((s) => s.advancedPrivacy.includes(key))
}

/** The default message timer for new chats (seconds, 0 = off). */
export function getDefaultMessageTimer(): number {
  return useChatPrefs.getState().defaultTimer ?? 0
}
export function setDefaultMessageTimer(seconds: number): void {
  useChatPrefs.getState().setDefaultTimer(seconds)
}
/** Are link previews on? (Privacy → Link previews.) */
export function linkPreviewsOn(): boolean {
  return useChatPrefs.getState().linkPreviews !== false
}

export function useIsMuted(key: string): boolean {
  return useChatPrefs((s) => { const u = s.mutedUntil[key]; return u !== undefined && (u === -1 || u > Date.now()) })
}

// `label` is a getter so it always reflects the current app language.
// The in-chat timer menu (tester round 23 Nov): 24 hours, 7 days, 30 days, Off.
// (A literal list, not built from an import at load time; r1123Model.TIMER_CHOICES is the same, test-checked.)
export const DISAPPEAR_OPTIONS: { readonly label: string; seconds: number }[] = [86_400, 604_800, 2_592_000, 0].map((seconds) => ({
  get label() { return timerText(seconds, rChat23Now) }, seconds
}))
/** Any timer's label (also 90 days, which the default timer and older phones may still use). */
export function disappearLabel(seconds: number | undefined): string {
  return timerText(seconds, rChat23Now)
}
