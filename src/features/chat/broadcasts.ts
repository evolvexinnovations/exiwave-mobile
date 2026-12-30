import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * Broadcast lists (WhatsApp): kept on this phone. Sending goes to each person as an ordinary private,
 * end-to-end encrypted message, so replies land in your chat with them; nobody sees the other recipients.
 */
export type Broadcast = { id: string; name: string; userIds: string[]; createdAt: string; sent: { text: string; at: string; to: number }[] }
export const MAX_BROADCAST_RECIPIENTS = 256

interface BroadcastState {
  lists: Broadcast[]
  create: (name: string, userIds: string[]) => string
  update: (id: string, patch: Partial<Pick<Broadcast, 'name' | 'userIds'>>) => void
  remove: (id: string) => void
  recordSent: (id: string, text: string, to: number) => void
}

export const useBroadcasts = create<BroadcastState>()(
  persist(
    (set) => ({
      lists: [],
      create: (name, userIds) => {
        const id = `bc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
        const ids = [...new Set(userIds)].slice(0, MAX_BROADCAST_RECIPIENTS)
        set((s) => ({ lists: [{ id, name: name.trim(), userIds: ids, createdAt: new Date().toISOString(), sent: [] }, ...s.lists] }))
        return id
      },
      update: (id, patch) => set((s) => ({ lists: s.lists.map((l) => (l.id === id ? { ...l, ...patch, ...(patch.userIds ? { userIds: [...new Set(patch.userIds)].slice(0, MAX_BROADCAST_RECIPIENTS) } : {}) } : l)) })),
      remove: (id) => set((s) => ({ lists: s.lists.filter((l) => l.id !== id) })),
      recordSent: (id, text, to) => set((s) => ({ lists: s.lists.map((l) => (l.id === id ? { ...l, sent: [...l.sent, { text, at: new Date().toISOString(), to }].slice(-200) } : l)) }))
    }),
    { name: 'exiwave-broadcasts', storage: createJSONStorage(() => AsyncStorage) }
  )
)
