import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * 22 Dec (owner mockup: Circle tab ⋮ → Archived circles): circles you archive move out of the Circle tab into
 * "Archived circles" on this phone. Nothing changes on the server — you stay a member and still get updates.
 */
type State = { ids: string[]; toggle: (id: string) => void; /** Circle settings asks Home to show Archived circles (not saved). */ openRequested: boolean; requestOpen: (v: boolean) => void }

export const useCircleArchive = create<State>()(
  persist(
    (set) => ({
      ids: [],
      toggle: (id) => set((s) => ({ ids: toggleId(s.ids, id) })),
      openRequested: false,
      requestOpen: (v) => set({ openRequested: v })
    }),
    { name: 'exiwave-circle-archive', storage: createJSONStorage(() => AsyncStorage), partialize: (s) => ({ ids: s.ids }) }
  )
)

/** Pure: archive ↔ unarchive one circle. */
export function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
}

/** Pure: the circles to list — archived ones only in the Archived view, the rest otherwise. */
export function visibleCircles<T extends { id: string }>(circles: readonly T[], archived: readonly string[], showArchived: boolean): T[] {
  return circles.filter((c) => archived.includes(c.id) === showArchived)
}
