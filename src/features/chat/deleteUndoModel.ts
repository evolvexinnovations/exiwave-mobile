// Pure (no React Native): "Delete for me" with Undo (TC-234).
//
// Deleting for me hides the messages on this phone at once and keeps them (in memory, still on disk) for a short
// window. Undo puts the SAME message objects back — same id, time, media and place in the conversation — so
// nothing is duplicated. When the window ends the deletion is made final on this phone only; the shared
// message and the other people's history are never touched.

/** How long Undo stays available. Configurable: callers may pass another value (2–30 s). */
export const DELETE_UNDO_MS = 5000
export function undoWindow(ms?: number | null): number {
  if (!ms || !Number.isFinite(ms)) return DELETE_UNDO_MS
  return Math.min(30_000, Math.max(2000, Math.round(ms)))
}

export type Removed<M> = { msg: M; afterId: string | null; index: number }

/** Take `ids` out of `list`, remembering for each where it was (the message just before it, and its index). */
export function removeKeepingPlace<M extends { id: string }>(list: M[], ids: readonly string[]): { kept: M[]; removed: Removed<M>[] } {
  const drop = new Set(ids)
  const kept: M[] = []
  const removed: Removed<M>[] = []
  list.forEach((m, index) => {
    if (drop.has(m.id)) removed.push({ msg: m, afterId: index > 0 ? list[index - 1].id : null, index })
    else kept.push(m)
  })
  return { kept, removed }
}

/**
 * Put removed messages back where they were. Each goes right after the message that preceded it (which may
 * itself have just been restored); if that one is gone meanwhile, by time; never twice (an id already in the
 * list is skipped). New messages that arrived during the window stay where they are.
 */
export function restoreInPlace<M extends { id: string; sentAt?: string }>(list: M[], removed: Removed<M>[]): M[] {
  const out = list.slice()
  const present = new Set(out.map((m) => m.id))
  for (const r of removed.slice().sort((a, b) => a.index - b.index)) {
    if (present.has(r.msg.id)) continue
    let at: number
    if (r.afterId === null) at = 0
    else {
      const prev = out.findIndex((m) => m.id === r.afterId)
      if (prev >= 0) at = prev + 1
      else {
        const t = r.msg.sentAt ?? ''
        const later = out.findIndex((m) => (m.sentAt ?? '') > t)
        at = later >= 0 ? later : out.length
      }
    }
    out.splice(at, 0, r.msg)
    present.add(r.msg.id)
  }
  return out
}

/** The snackbar text key: one message or several. */
export function undoLabel(count: number): 'one' | 'many' {
  return count === 1 ? 'one' : 'many'
}

/** Fraction of the Undo window left (for the countdown bar), 0..1. */
export function undoLeft(until: number, now: number, windowMs: number): number {
  if (windowMs <= 0) return 0
  return Math.max(0, Math.min(1, (until - now) / windowMs))
}
