import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { LocalScheduled } from './scheduledModel'

/**
 * 3 Dec: this phone's copies of its scheduled messages (plaintext, in the app's private storage — like the chat
 * history itself). The server holds only the sealed copy. Like the chats, they stay for the same account and are wiped when a different account signs in (session.ts).
 */
type State = {
  items: LocalScheduled[]
  add: (l: LocalScheduled) => void
  patch: (id: string, p: Partial<LocalScheduled>) => void
  remove: (id: string) => void
  reset: () => void
}

export const useScheduledStore = create<State>()(
  persist(
    (set) => ({
      items: [],
      add: (l) => set((s) => ({ items: [...s.items.filter((x) => x.id !== l.id), l] })),
      patch: (id, p) => set((s) => ({ items: s.items.map((x) => (x.id === id ? { ...x, ...p } : x)) })),
      remove: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
      reset: () => set({ items: [] })
    }),
    { name: 'exiwave-scheduled', storage: createJSONStorage(() => AsyncStorage), partialize: (s) => ({ items: s.items }) }
  )
)
