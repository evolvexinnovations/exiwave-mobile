import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { StatusBody } from './model'

/**
 * Status archive (WhatsApp): your own statuses are kept on this phone after the 24 hours so you can look
 * back at them or post one again. Only on this phone; media keys are never stored here (the archive
 * points at the plaintext copy the author already keeps), and it can be turned off or cleared.
 */
export type ArchivedStatus = { id: string; body: StatusBody; uri?: string; createdAt: string }
export const MAX_ARCHIVE = 300

interface ArchiveState {
  enabled: boolean
  items: ArchivedStatus[]
  setEnabled: (v: boolean) => void
  add: (a: ArchivedStatus) => void
  remove: (id: string) => void
  clear: () => void
}

export const useStatusArchive = create<ArchiveState>()(persist((set) => ({
  enabled: true,
  items: [],
  setEnabled: (v) => set({ enabled: v }),
  add: (a) => set((s) => (!s.enabled || s.items.some((x) => x.id === a.id) ? s : { items: [a, ...s.items].slice(0, MAX_ARCHIVE) })),
  remove: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
  clear: () => set({ items: [] })
}), { name: 'exiwave-status-archive', storage: createJSONStorage(() => AsyncStorage) }))

export function archiveStatus(a: ArchivedStatus): void {
  try { useStatusArchive.getState().add(a) } catch { /* archive is best-effort */ }
}
