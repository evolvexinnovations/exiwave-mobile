import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * Contacts saved INSIDE ExiWave from a shared contact card ("Save contact"), with an optional note.
 * People on ExiWave are also added to the ExiWave contact list (server alias); this keeps the note and
 * numbers that aren't on ExiWave yet, so they show in New Chat with Invite — no phone address book needed.
 */
export type SavedContact = { phone: string; name: string; note?: string; userId?: string | null; savedAt: number }

type State = {
  items: SavedContact[]
  save: (c: Omit<SavedContact, 'savedAt'>) => void
  remove: (phone: string) => void
  /** A number saved earlier joined ExiWave (found by discovery). */
  link: (phone: string, userId: string) => void
}

const MAX_SAVED = 1000

export const useSavedContacts = create<State>()(persist((set) => ({
  items: [],
  save: (c) => set((s) => {
    const rest = s.items.filter((x) => x.phone !== c.phone)
    return { items: [{ ...c, name: c.name.trim().slice(0, 120), ...(c.note?.trim() ? { note: c.note.trim().slice(0, 500) } : { note: undefined }), savedAt: Date.now() }, ...rest].slice(0, MAX_SAVED) }
  }),
  remove: (phone) => set((s) => ({ items: s.items.filter((x) => x.phone !== phone) })),
  link: (phone, userId) => set((s) => {
    const i = s.items.findIndex((x) => x.phone === phone)
    if (i === -1 || s.items[i].userId === userId) return s
    const items = [...s.items]
    items[i] = { ...items[i], userId }
    return { items }
  })
}), {
  name: 'exiwave.savedContacts',
  storage: createJSONStorage(() => AsyncStorage),
  partialize: (s) => ({ items: s.items })
}))

/** The note saved for this ExiWave user, if any (shown on their contact screen). */
export function noteFor(userId: string): string | undefined {
  return useSavedContacts.getState().items.find((x) => x.userId === userId)?.note
}
