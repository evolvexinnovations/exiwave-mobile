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
      // Never moves back: a later plain "now" (phone clock behind the server's) can't bring old calls back.
      markCleared: (key, at) => set((s) => {
        const k = key.toLowerCase()
        const next = laterStamp(s.clearedAt[k], at ?? new Date().toISOString())
        return next === s.clearedAt[k] ? s : { clearedAt: { ...s.clearedAt, [k]: next } }
      })
    }),
    { name: 'exiwave-cleared-calls', storage: createJSONStorage(() => AsyncStorage) }
  )
)

/** The later of two times (ISO); a missing or unreadable one loses. */
export function laterStamp(a: string | undefined, b: string): string {
  const ta = a ? Date.parse(a) : NaN, tb = Date.parse(b)
  if (!Number.isFinite(ta)) return b
  if (!Number.isFinite(tb)) return a as string
  return tb > ta ? b : (a as string)
}

/**
 * 30 Dec (tester row 1, again: call cards stayed after Clear chat): the call times come from the server's clock and
 * "now" from the phone's — a phone clock running behind left the latest calls looking newer than the clear. The clear
 * time is now at least just after the newest call card on screen.
 */
export function clearStamp(cards: { at: string }[], now: number): string {
  let t = now
  for (const c of cards) { const at = Date.parse(c.at); if (Number.isFinite(at) && at + 1 > t) t = at + 1 }
  return new Date(t).toISOString()
}

/** Calls that started after the chat was last cleared (all of them if it never was). */
export function afterClear<T extends { at: string }>(cards: T[], clearedAt: string | undefined): T[] {
  if (!clearedAt) return cards
  const t = Date.parse(clearedAt)
  return Number.isFinite(t) ? cards.filter((c) => Date.parse(c.at) > t) : cards
}
