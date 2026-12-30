import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { nextReactionActivity, type ReactionActivity, type ReactionEvent } from './listModel'

/**
 * The latest reaction per chat ("You reacted 👍 to “hello”"), shown in the chat list until a newer
 * message arrives (WhatsApp). Reactions ride inside the encrypted message flow, so only the phone knows
 * them; kept on this phone so the line survives a restart.
 */
type State = {
  byKey: Record<string, ReactionActivity>
  record: (events: ReactionEvent[], myId: string | null) => void
  forget: (key: string) => void
}

export const useReactionActivity = create<State>()(persist((set) => ({
  byKey: {},
  record: (events, myId) => set((s) => {
    let next = s.byKey
    for (const e of events) {
      const cur = next[e.key]
      const upd = nextReactionActivity(cur, e, myId)
      if (upd === cur) continue
      if (next === s.byKey) next = { ...next }
      if (upd) next[e.key] = upd; else delete next[e.key]
    }
    return next === s.byKey ? s : { byKey: next }
  }),
  forget: (key) => set((s) => {
    if (!s.byKey[key]) return s
    const next = { ...s.byKey }
    delete next[key]
    return { byKey: next }
  })
}), {
  name: 'exiwave.reactionActivity',
  storage: createJSONStorage(() => AsyncStorage),
  partialize: (s) => ({ byKey: s.byKey })
}))

/** Record reaction events from anywhere (message store sync, my own react()); never throws. */
export function recordReactions(events: ReactionEvent[], myId: string | null): void {
  if (!events.length) return
  try { useReactionActivity.getState().record(events, myId) } catch { /* not available in tests */ }
}
