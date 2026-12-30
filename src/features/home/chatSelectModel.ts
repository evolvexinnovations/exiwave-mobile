/**
 * 6 Dec (owner list: "multi-select chats — pin, delete, mute, archive, block"): long-press a chat to select it,
 * tap others to add / remove. Pure (tested in test/owner-1206.test.ts).
 */
export function toggleKey(sel: readonly string[], key: string): string[] {
  return sel.includes(key) ? sel.filter((k) => k !== key) : [...sel, key]
}

/** Pin when any selected chat isn't pinned (and it fits under the limit); unpin when all are. */
export function pinPlan(sel: readonly string[], pinned: readonly string[], max: number): { action: 'pin' | 'unpin'; keys: string[]; overLimit: boolean } {
  const notPinned = sel.filter((k) => !pinned.includes(k))
  if (notPinned.length === 0) return { action: 'unpin', keys: [...sel], overLimit: false }
  const room = Math.max(0, max - pinned.length)
  return { action: 'pin', keys: notPinned.slice(0, room), overLimit: notPinned.length > room }
}

/** Mute when any selected chat isn't muted; unmute when all are. */
export function mutePlan(sel: readonly string[], isMuted: (k: string) => boolean): 'mute' | 'unmute' {
  return sel.every(isMuted) ? 'unmute' : 'mute'
}

/** Archive when any selected chat isn't archived; unarchive when all are. */
export function archivePlan(sel: readonly string[], archived: readonly string[]): 'archive' | 'unarchive' {
  return sel.every((k) => archived.includes(k)) ? 'unarchive' : 'archive'
}

/** Block applies only to 1:1 chats with someone else (never groups or "Message yourself"). */
export function blockable(sel: readonly string[], myId: string | null | undefined): string[] {
  return sel.filter((k) => k.startsWith('direct:')).map((k) => k.slice(7)).filter((id) => !!id && id.toLowerCase() !== (myId ?? '').toLowerCase())
}

/** The ⋮ menu while chats are selected: Mark as read, Favourite, Block (direct chats only), More options (one chat). */
export type SelectMenuItem = 'read' | 'favourite' | 'block' | 'more'
export function selectMenuItems(o: { count: number; blockable: number }): SelectMenuItem[] {
  return ['read', 'favourite', ...(o.blockable > 0 ? (['block'] as const) : []), ...(o.count === 1 ? (['more'] as const) : [])]
}
