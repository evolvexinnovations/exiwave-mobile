import { useEffect } from 'react'
import { create } from 'zustand'
import type { LiveKitSession } from '../../core/calls/livekitSession'
import { applyCallData, pruneFloating, forgetParticipant, parseCallData, acceptReaction, EMPTY_REACTIONS, REACTION_MS, type ReactionsState, type CallDataMsg } from './reactionsModel'

/** Reaction ids already shown in this call (TC-343: no duplicates). */
const seen = new Set<string>()

/** Live reactions / raised hands for the current call (cleared when the call's room changes). */
interface Store extends ReactionsState {
  apply: (from: string, msg: CallDataMsg) => void
  prune: () => void
  forget: (who: string) => void
  clear: () => void
}

let seq = 0
export const useCallReactions = create<Store>((set, get) => ({
  ...EMPTY_REACTIONS,
  apply: (from, msg) => {
    if (!acceptReaction(seen, msg, Date.now())) return
    const id = msg.t === 'react' && msg.id ? `${from}:${msg.id}` : `r${++seq}`
    const s = applyCallData({ floating: get().floating, hands: get().hands }, from, msg, Date.now(), id)
    set({ floating: s.floating, hands: s.hands })
  },
  prune: () => {
    const cur = { floating: get().floating, hands: get().hands }
    const s = pruneFloating(cur, Date.now())
    if (s !== cur) set({ floating: s.floating })
  },
  forget: (who) => { const s = forgetParticipant({ floating: get().floating, hands: get().hands }, who); set({ floating: s.floating, hands: s.hands }) },
  clear: () => { seen.clear(); set({ ...EMPTY_REACTIONS }) }
}))

/** Send a reaction / hand to everyone in the room, and show it on my own tile. */
export function sendCallData(lk: LiveKitSession | null, myId: string, msg: CallDataMsg) {
  if (!lk) return
  // Every reaction gets its own id and time, so the other phone shows it once and never a stale one (TC-343).
  const out: CallDataMsg = msg.t === 'react' ? { ...msg, id: msg.id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, at: msg.at ?? Date.now() } : msg
  void lk.sendData(out as unknown as Record<string, unknown>)
  useCallReactions.getState().apply(myId, out)
}

/** Listen on the call's data channel while the room is up; drops expired emoji. */
export function useCallReactionsListener(lk: LiveKitSession | null, participants: string[] | null) {
  useEffect(() => {
    const st = useCallReactions.getState()
    st.clear()
    if (!lk) return
    const off = lk.addDataListener((from, p) => { const m = parseCallData(p); if (m) useCallReactions.getState().apply(from, m) })
    const id = setInterval(() => useCallReactions.getState().prune(), Math.round(REACTION_MS / 6))
    return () => { off(); clearInterval(id); useCallReactions.getState().clear() }
  }, [lk])
  // Someone left: their hand goes down.
  const key = participants?.join(',') ?? ''
  useEffect(() => {
    if (!participants) return
    const here = new Set(participants)
    const s = useCallReactions.getState()
    for (const who of new Set([...Object.keys(s.hands), ...s.floating.map((f) => f.from)])) if (!here.has(who)) s.forget(who)
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
}
