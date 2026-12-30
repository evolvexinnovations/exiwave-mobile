import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * 5 Dec (owner mockup, Contact info → "Media visibility"): per chat, whether photos and videos from it are also
 * saved to the phone's gallery. 'default' follows Settings → Chats → "Save to gallery"; 'on' / 'off' override it
 * for that chat only (WhatsApp). Advanced chat privacy still wins (never saved).
 */
export type MediaVisibility = 'default' | 'on' | 'off'

export function effectiveMediaVisible(choice: MediaVisibility | undefined, globalOn: boolean): boolean {
  return choice === 'on' ? true : choice === 'off' ? false : globalOn
}

type State = { byChat: Record<string, 'on' | 'off'>; set: (key: string, v: MediaVisibility) => void }
export const useMediaVisibility = create<State>()(
  persist(
    (set) => ({
      byChat: {},
      set: (key, v) => set((s) => {
        const next = { ...s.byChat }
        if (v === 'default') delete next[key]; else next[key] = v
        return { byChat: next }
      }),
    }),
    { name: 'exiwave-media-visibility', storage: createJSONStorage(() => AsyncStorage) }
  )
)
export function mediaVisibilityOf(key: string | null): MediaVisibility {
  return (key && useMediaVisibility.getState().byChat[key]) || 'default'
}
