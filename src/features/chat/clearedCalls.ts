import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * 29 Dec (tester row 74): "Clear chat" also hides the call cards (Voice call / Video call) of that chat. The Calls
 * tab keeps its log (as in WhatsApp); only the chat stops showing calls from before the clear.
 */
type State = { clearedAt: Record<string, string>; markCleared: (key: string, at?: string) => void }

export const useClearedCalls = create<State>()(
  persist(
    (set) => ({
      clearedAt: {},
      markCleared: (key, at) => set((s) => ({ clearedAt: { ...s.clearedAt, [key.toLowerCase()]: at ?? new Date().toISOString() } }))
    }),
    { name: 'exiwave-cleared-calls', storage: createJSONStorage(() => AsyncStorage) }
  )
)

/** Calls that started after the chat was last cleared (all of them if it never was). */
export function afterClear<T extends { at: string }>(cards: T[], clearedAt: string | undefined): T[] {
  if (!clearedAt) return cards
  const t = Date.parse(clearedAt)
  return Number.isFinite(t) ? cards.filter((c) => Date.parse(c.at) > t) : cards
}
