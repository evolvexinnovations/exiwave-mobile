import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { AppLockMode } from './appLockModel'
import { rememberSilenced } from '../calls/silenceModel'

/**
 * On-device settings for round 8: app lock, silence unknown callers (+ which calls were silenced, for
 * the Calls tab) and whether a chat-lock secret code is set. The code's salted hash lives in secure
 * storage (secretCode.ts); only the "is set" flag is kept here so the chat list can decide instantly.
 */
interface R8Prefs {
  appLock: AppLockMode
  silenceUnknown: boolean
  silencedCalls: string[]
  hasSecret: boolean
  setAppLock: (m: AppLockMode) => void
  setSilenceUnknown: (v: boolean) => void
  markSilenced: (callId: string) => void
  setHasSecret: (v: boolean) => void
}

export const useR8Prefs = create<R8Prefs>()(
  persist(
    (set) => ({
      appLock: 'off',
      silenceUnknown: false,
      silencedCalls: [],
      hasSecret: false,
      setAppLock: (appLock) => set({ appLock }),
      setSilenceUnknown: (silenceUnknown) => set({ silenceUnknown }),
      markSilenced: (callId) => set((s) => ({ silencedCalls: rememberSilenced(s.silencedCalls, callId) })),
      setHasSecret: (hasSecret) => set({ hasSecret })
    }),
    { name: 'exiwave-r8-prefs', storage: createJSONStorage(() => AsyncStorage) }
  )
)

/** Locked-chats folder opened with biometrics or the secret code: chats inside open without asking again for a short while. */
export const REVEAL_MS = 5 * 60_000
/**
 * 21 Dec (tester row 24): the secret code only makes the "Locked chats" entry appear (`entry`); the chats show after
 * tapping it and passing the lock. Leaving the app (hide) takes both away again.
 */
interface Reveal { until: number; entry: boolean; reveal: (now: number) => void; showEntry: () => void; hide: () => void }
export const useLockedReveal = create<Reveal>((set) => ({
  until: 0,
  entry: false,
  reveal: (now) => set({ until: now + REVEAL_MS }),
  showEntry: () => set({ entry: true }),
  hide: () => set({ until: 0, entry: false })
}))
