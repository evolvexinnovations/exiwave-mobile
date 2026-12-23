import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { realtime, type RealtimeFrame } from '../../core/realtime/ws'
import { typingLabel, typingUntil, type TypingEntry } from './typingLabel'

/**
 * Live "is typing / recording" state per conversation, fed by ephemeral `typing` frames. Entries
 * expire on their own (server TTL, ~6 s) so a lost connection or killed app never leaves a stale
 * indicator; nothing is persisted or replayed.
 */
type TypingState = { byKey: Record<string, Record<string, TypingEntry>>; put: (key: string, userId: string, e: TypingEntry | null) => void; clear: () => void }

export const useTypingStore = create<TypingState>()((set) => ({
  byKey: {},
  clear: () => set((s) => (Object.keys(s.byKey).length ? { byKey: {} } : s)),
  put: (key, userId, e) => set((s) => {
    const cur = { ...(s.byKey[key] ?? {}) }
    if (e) cur[userId] = e; else delete cur[userId]
    return { byKey: { ...s.byKey, [key]: cur } }
  })
}))

let installed = false
/** Start listening for typing frames (idempotent; called once from AppServices). */
export function installTypingListener() {
  if (installed) return
  installed = true
  realtime.on((frame: RealtimeFrame) => {
    if (frame.type !== 'typing') return
    const d = frame.data as { conversationType?: string; groupId?: string | null; userId?: string; kind?: string; ttlMs?: number }
    if (!d.userId || !d.kind) return
    const key = d.conversationType === 'GROUP' && d.groupId ? `group:${d.groupId}` : `direct:${d.userId}`
    if (d.kind === 'STOP') { useTypingStore.getState().put(key, d.userId, null); return }
    useTypingStore.getState().put(key, d.userId, { kind: d.kind === 'RECORDING' ? 'recording' : 'typing', until: typingUntil(d.ttlMs, Date.now()) })
  })
  // TC-260: with the connection gone no STOP can arrive, so nobody is shown as typing any more.
  realtime.onConnection((c) => { if (!c.connected) useTypingStore.getState().clear() })
}

/** Who is typing/recording in this conversation right now (re-renders while entries are live). */
export function useTyping(key: string): Record<string, TypingEntry> {
  const entries = useTypingStore((s) => s.byKey[key])
  const [, tick] = useState(0)
  useEffect(() => {
    if (!entries || Object.keys(entries).length === 0) return
    const h = setInterval(() => {
      // Drop entries whose time is up, so the store empties and this timer stops (it used to tick
      // every second for as long as the chat stayed open after anyone had typed once).
      const now = Date.now()
      for (const [uid, e] of Object.entries(useTypingStore.getState().byKey[key] ?? {})) if (e.until <= now) useTypingStore.getState().put(key, uid, null)
      tick((n) => n + 1)
    }, 1000)
    return () => clearInterval(h)
  }, [entries, key])
  return entries ?? {}
}

export { typingLabel }

/** Sender side: throttled TYPING while composing, STOP when cleared/sent/left. */
export class TypingSender {
  private last = 0
  private active = false
  constructor(private target: { conversationType: 'DIRECT' | 'GROUP'; peerId?: string; groupId?: string }) {}
  typing() {
    const now = Date.now()
    if (now - this.last < 3000) return
    this.last = now
    this.active = true
    realtime.typing({ ...this.target, kind: 'TYPING' })
  }
  recording() { this.active = true; this.last = 0; realtime.typing({ ...this.target, kind: 'RECORDING' }) }
  stop() {
    if (!this.active) return
    this.active = false
    this.last = 0
    realtime.typing({ ...this.target, kind: 'STOP' })
  }
}
