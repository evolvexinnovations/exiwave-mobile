import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * On-device state for round 8 chat features: voice-note transcripts (made on this phone, cached per
 * message id), message reminders ("Remind me") and the local notification ids planned for events.
 */
export type TranscriptState = { status: 'working' } | { status: 'done'; text: string } | { status: 'empty' | 'unsupported' | 'failed' | 'denied' }
export type MessageReminder = { id: string; key: string; messageId: string; at: number; preview: string }

interface Round8State {
  transcripts: Record<string, TranscriptState>
  reminders: MessageReminder[]
  /** event message id -> local notification ids planned for it */
  eventNotifs: Record<string, string[]>
  setTranscript: (messageId: string, t: TranscriptState | null) => void
  addReminder: (r: MessageReminder) => void
  removeReminder: (id: string) => void
  setEventNotifs: (messageId: string, ids: string[]) => void
}

export const useRound8Store = create<Round8State>()(
  persist(
    (set) => ({
      transcripts: {},
      reminders: [],
      eventNotifs: {},
      setTranscript: (messageId, t) => set((s) => {
        const next = { ...s.transcripts }
        if (t) next[messageId] = t; else delete next[messageId]
        return { transcripts: next }
      }),
      addReminder: (r) => set((s) => ({ reminders: [...s.reminders.filter((x) => x.id !== r.id), r].sort((a, b) => a.at - b.at) })),
      removeReminder: (id) => set((s) => ({ reminders: s.reminders.filter((r) => r.id !== id) })),
      setEventNotifs: (messageId, ids) => set((s) => {
        const next = { ...s.eventNotifs }
        if (ids.length) next[messageId] = ids; else delete next[messageId]
        return { eventNotifs: next }
      })
    }),
    {
      name: 'exiwave-round8-chat',
      storage: createJSONStorage(() => AsyncStorage),
      // A transcript still "working" when the app closed never finishes: don't keep it.
      partialize: (s) => ({
        transcripts: Object.fromEntries(Object.entries(s.transcripts).filter(([, v]) => v.status !== 'working')),
        reminders: s.reminders,
        eventNotifs: s.eventNotifs
      })
    }
  )
)

/** Reminders for one chat that are still ahead. */
export function remindersFor(list: MessageReminder[], key: string, now: number): MessageReminder[] {
  return list.filter((r) => r.key === key && r.at > now)
}
