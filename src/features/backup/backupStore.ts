import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

export type BackupFrequency = 'daily' | 'weekly' | 'monthly' | 'manual'
export const FREQUENCIES: { value: BackupFrequency; label: string; hint: string }[] = [
  { value: 'daily', label: 'Daily', hint: 'Backs up every day when you open ExiWave.' },
  { value: 'weekly', label: 'Weekly', hint: 'Backs up once a week.' },
  { value: 'monthly', label: 'Monthly', hint: 'Backs up once a month.' },
  { value: 'manual', label: 'Only when I tap "Back up"', hint: 'Never automatic.' }
]

export type BackupDestination = 'exiwave' | 'drive'
export interface BackupProgress { phase: 'messages' | 'media' | 'local' | 'restore-messages' | 'restore-media'; done: number; total: number }

interface BackupState {
  // persisted preferences / bookkeeping
  frequency: BackupFrequency
  includeVideos: boolean
  destination: BackupDestination   // where the scheduled cloud backup goes
  localFolderUri: string | null    // SAF folder for the nightly on-phone copy (null = off)
  lastBackupAt: string | null
  lastBackupBytes: number
  lastLocalBackupAt: string | null
  uploadedMedia: string[]          // store names already present in the cloud backup (per destination)
  // transient
  running: boolean
  progress: BackupProgress | null
  lastError: string | null
  setFrequency: (f: BackupFrequency) => void
  setIncludeVideos: (v: boolean) => void
  setDestination: (d: BackupDestination) => void
  setLocalFolderUri: (uri: string | null) => void
  recordLocalSuccess: (at: string) => void
  markUploaded: (ids: string[]) => void
  setUploaded: (ids: string[]) => void
  recordSuccess: (at: string, bytes: number) => void
  setRunning: (running: boolean, progress?: BackupProgress | null) => void
  setProgress: (p: BackupProgress | null) => void
  setError: (e: string | null) => void
  clearBookkeeping: () => void
}

export const useBackupStore = create<BackupState>()(
  persist(
    (set) => ({
      frequency: 'daily',
      includeVideos: true,
      destination: 'drive',   // 15 Dec: new backups never go to ExiWave cloud (Drive and/or a phone folder)
      localFolderUri: null,
      lastBackupAt: null,
      lastBackupBytes: 0,
      lastLocalBackupAt: null,
      uploadedMedia: [],
      running: false,
      progress: null,
      lastError: null,
      setFrequency: (frequency) => set({ frequency }),
      setIncludeVideos: (includeVideos) => set({ includeVideos }),
      // Switching destination resets "already uploaded" bookkeeping — the other store has none of it.
      setDestination: (destination) => set((s) => (s.destination === destination ? {} : { destination, uploadedMedia: [], lastBackupAt: null, lastBackupBytes: 0 })),
      setLocalFolderUri: (localFolderUri) => set({ localFolderUri, lastLocalBackupAt: null }),
      recordLocalSuccess: (lastLocalBackupAt) => set({ lastLocalBackupAt }),
      markUploaded: (ids) => set((s) => ({ uploadedMedia: [...new Set([...s.uploadedMedia, ...ids])] })),
      setUploaded: (ids) => set({ uploadedMedia: [...new Set(ids)] }),
      recordSuccess: (lastBackupAt, lastBackupBytes) => set({ lastBackupAt, lastBackupBytes, lastError: null }),
      setRunning: (running, progress = null) => set({ running, progress }),
      setProgress: (progress) => set({ progress }),
      setError: (lastError) => set({ lastError }),
      clearBookkeeping: () => set({ lastBackupAt: null, lastBackupBytes: 0, uploadedMedia: [] })
    }),
    {
      name: 'exiwave-backup',
      storage: createJSONStorage(() => AsyncStorage),
      // 15 Dec: backups that went to ExiWave cloud now go to Google Drive. Its "already uploaded" list and last
      // backup time described ExiWave cloud, so they start fresh (or Drive would miss those photos).
      version: 2,
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as Partial<BackupState>
        return (version < 2 && p.destination !== 'drive' ? { ...p, destination: 'drive', uploadedMedia: [], lastBackupAt: null, lastBackupBytes: 0 } : p) as BackupState
      },
      partialize: (s) => ({ frequency: s.frequency, includeVideos: s.includeVideos, destination: s.destination, localFolderUri: s.localFolderUri, lastBackupAt: s.lastBackupAt, lastBackupBytes: s.lastBackupBytes, lastLocalBackupAt: s.lastLocalBackupAt, uploadedMedia: s.uploadedMedia })
    }
  )
)

/** Is a scheduled backup due, given the chosen frequency? */
export function isBackupDue(frequency: BackupFrequency, lastBackupAt: string | null, now = Date.now()): boolean {
  if (frequency === 'manual') return false
  if (!lastBackupAt) return true
  const age = now - new Date(lastBackupAt).getTime()
  const day = 86_400_000
  return age >= (frequency === 'daily' ? day : frequency === 'weekly' ? 7 * day : 30 * day)
}
