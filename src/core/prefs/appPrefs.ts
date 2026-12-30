import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { DEFAULT_NOTIF_STYLE, type NotifStyle } from '../../features/notifications/notifStyle'

export type Lang = 'en' | 'te' | 'ta' | 'hi'
// 8 Dec (owner): "organise languages list" - English first (the app default), then the rest A-Z by
// English name, so the list reads in a predictable order instead of however they were first typed in.
export const LANGUAGES: { code: Lang; label: string; english: string }[] = [
  { code: 'en', label: 'English', english: 'English' },
  { code: 'hi', label: 'हिन्दी', english: 'Hindi' },
  { code: 'ta', label: 'தமிழ்', english: 'Tamil' },
  { code: 'te', label: 'తెలుగు', english: 'Telugu' }
]

interface PrefsState {
  gamesEnabled: boolean
  /** Exi may read chats on this phone (decrypted locally) to answer questions about them. */
  exiChatAccess: boolean
  /** Exi speaks its replies aloud when you asked by voice. */
  exiSpeak: boolean
  /** Always-on "Hey Exi" wake word (Android foreground service). */
  heyExi: boolean
  /** The user has seen Exi's welcome + capability setup panel. */
  exiOnboarded: boolean
  /** Exi may track birthdays / important dates (server feature; needs notifications to remind). */
  exiDates: boolean
  /** Preferred text-to-speech voice identifier per app language (picked once from the device voices). */
  exiVoices: Partial<Record<Lang, string>>
  professionalMode: boolean
  language: Lang
  /** Show sender + message text in notifications (off = just "New message", like WhatsApp's toggle). */
  notificationPreview: boolean
  /** 11 Dec: what message notifications show - name and message / name only / nothing. Unset = from notificationPreview. */
  notificationContent?: 'full' | 'name' | 'none'
  setNotificationContent: (v: 'full' | 'name' | 'none') => void
  /** Home screen: show the rotating greeting/quote strip at the top of Chats. Settings → Account. */
  showHomeGreeting: boolean
  /** The "Today is X's birthday" strip under the greeting on Chats (8 Dec: couldn't find a toggle for it). */
  showBirthdayWishes: boolean
  /** 8 Dec: which of morning/afternoon/evening/night greetings are OFF (all on by default). Lets
   *  someone keep "good morning" but turn off "good night", say, instead of all-or-nothing. */
  hiddenGreetingSlots: ('morning' | 'afternoon' | 'evening' | 'night')[]
  /** Media visibility: also file photos/videos/audio into ExiWave gallery albums. */
  saveToGallery: boolean
  /** Screenshot restriction: block screenshots/screen recording on profile & chat screens. */
  blockScreenshots: boolean
  /** 28 Dec: "Your security code with X changed" in chats (WhatsApp: off by default). */
  showSecurityNotices: boolean
  setShowSecurityNotices: (v: boolean) => void
  /** Appearance: follow the phone, or force light/dark. */
  themeMode: 'system' | 'light' | 'dark'
  /** Colour style: 'neon' (default: black + purple/pink) or 'classic' (the earlier navy/indigo). */
  colorStyle: 'neon' | 'classic'
  setColorStyle: (c: 'neon' | 'classic') => void
  /** In-chat sounds: tone on send and on a message arriving in the open chat. */
  chatTones: boolean
  setChatTones: (v: boolean) => void
  /** Incoming-call sound for everyone without their own (TC-322): ExiWave's tone (default), phone ringtone, silent. */
  callRingtone: 'exiwave' | 'phone' | 'silent'
  callVibrate: boolean
  /** Settings → Notifications: vibration, pop-up, lock screen, app icon badge (features/notifications/notifStyle.ts). */
  notifStyle: NotifStyle
  setNotifStyle: (v: Partial<NotifStyle>) => void
  setCallRingtone: (v: 'exiwave' | 'phone' | 'silent') => void
  setCallVibrate: (v: boolean) => void
  hydrated: boolean
  setGames: (v: boolean) => void
  setExiChatAccess: (v: boolean) => void
  setExiSpeak: (v: boolean) => void
  setHeyExi: (v: boolean) => void
  setExiOnboarded: (v: boolean) => void
  setExiDates: (v: boolean) => void
  setExiVoice: (lang: Lang, id: string) => void
  setProfessionalMode: (v: boolean) => void
  setLanguage: (l: Lang) => void
  setNotificationPreview: (v: boolean) => void
  setShowHomeGreeting: (v: boolean) => void
  setShowBirthdayWishes: (v: boolean) => void
  toggleGreetingSlot: (slot: 'morning' | 'afternoon' | 'evening' | 'night') => void
  setSaveToGallery: (v: boolean) => void
  setBlockScreenshots: (v: boolean) => void
  setThemeMode: (m: 'system' | 'light' | 'dark') => void
}

/**
 * Local, per-device app preferences (never leaves the device). `games visible` is derived:
 * games show only when the user has them on AND Professional Mode is off — Professional Mode is a
 * distraction-free master switch that hides games/gamification without flipping the user's own
 * Games toggle, so turning Professional Mode off restores their previous choice.
 */
export const useAppPrefs = create<PrefsState>()(
  persist(
    (set) => ({
      gamesEnabled: true,
      exiChatAccess: true,
      exiSpeak: true,
      heyExi: false,
      exiOnboarded: false,
      exiDates: true,
      exiVoices: {},
      professionalMode: false,
      language: 'en',
      notificationPreview: true,
      // 22 Dec: the greeting strip is off by default (turn it on in Settings → Account → Greeting messages).
      showHomeGreeting: false,
      showBirthdayWishes: true,
      hiddenGreetingSlots: [],
      saveToGallery: true,
      blockScreenshots: true,
      showSecurityNotices: false,
      themeMode: 'dark',
      colorStyle: 'neon',
      chatTones: true,
      callRingtone: 'exiwave',
      callVibrate: true,
      notifStyle: DEFAULT_NOTIF_STYLE,
      hydrated: false,
      setGames: (v) => set({ gamesEnabled: v }),
      setExiChatAccess: (v) => set({ exiChatAccess: v }),
      setExiSpeak: (v) => set({ exiSpeak: v }),
      setHeyExi: (v) => set({ heyExi: v }),
      setExiOnboarded: (v) => set({ exiOnboarded: v }),
      setExiDates: (v) => set({ exiDates: v }),
      setExiVoice: (lang, id) => set((s) => ({ exiVoices: { ...s.exiVoices, [lang]: id } })),
      setProfessionalMode: (v) => set({ professionalMode: v }),
      setLanguage: (l) => set({ language: l }),
      setNotificationPreview: (v) => set({ notificationPreview: v, notificationContent: v ? 'full' : 'name' }),
      setNotificationContent: (v) => set({ notificationContent: v, notificationPreview: v === 'full' }),
      setShowHomeGreeting: (v) => set({ showHomeGreeting: v }),
      setShowBirthdayWishes: (v) => set({ showBirthdayWishes: v }),
      toggleGreetingSlot: (slot) => set((st) => ({ hiddenGreetingSlots: st.hiddenGreetingSlots.includes(slot) ? st.hiddenGreetingSlots.filter((x) => x !== slot) : [...st.hiddenGreetingSlots, slot] })),
      setSaveToGallery: (v) => set({ saveToGallery: v }),
      setBlockScreenshots: (v) => set({ blockScreenshots: v }),
      setShowSecurityNotices: (v) => set({ showSecurityNotices: v }),
      setThemeMode: (m) => set({ themeMode: m }),
      setColorStyle: (c) => set({ colorStyle: c }),
      setChatTones: (v) => set({ chatTones: v }),
      setCallRingtone: (v) => set({ callRingtone: v }),
      setCallVibrate: (v) => set({ callVibrate: v }),
      setNotifStyle: (v) => set((s) => ({ notifStyle: { ...DEFAULT_NOTIF_STYLE, ...s.notifStyle, ...v } }))
    }),
    {
      name: 'exiwave-prefs',
      storage: createJSONStorage(() => AsyncStorage),
      // v1 (22 Dec): greetings became off by default, so phones that never chose switch off once too.
      version: 1,
      migrate: (persisted, from) => migratePrefs(persisted, from) as never,
      partialize: (s) => ({ gamesEnabled: s.gamesEnabled, professionalMode: s.professionalMode, language: s.language, notificationPreview: s.notificationPreview, notificationContent: s.notificationContent, showHomeGreeting: s.showHomeGreeting, hiddenGreetingSlots: s.hiddenGreetingSlots, showBirthdayWishes: s.showBirthdayWishes, saveToGallery: s.saveToGallery, blockScreenshots: s.blockScreenshots, showSecurityNotices: s.showSecurityNotices, themeMode: s.themeMode, colorStyle: s.colorStyle, chatTones: s.chatTones, exiChatAccess: s.exiChatAccess, exiSpeak: s.exiSpeak, heyExi: s.heyExi, exiOnboarded: s.exiOnboarded, exiDates: s.exiDates, exiVoices: s.exiVoices, callRingtone: s.callRingtone, callVibrate: s.callVibrate, notifStyle: s.notifStyle }),
      onRehydrateStorage: () => () => useAppPrefs.setState({ hydrated: true })
    }
  )
)

/** Pure: upgrades saved preferences from an older version (see `version` above). */
export function migratePrefs(persisted: unknown, from: number): Record<string, unknown> {
  const saved = (persisted && typeof persisted === 'object' ? persisted : {}) as Record<string, unknown>
  return from < 1 ? { ...saved, showHomeGreeting: false } : saved
}

/** Games are visible only when enabled and not suppressed by Professional Mode. */
export function useGamesVisible(): boolean {
  return useAppPrefs((s) => s.gamesEnabled && !s.professionalMode)
}
