// Pure (no React Native): the phone's own copy of the groups the user is in (names for the chat list).

/** What the chat list needs to show a group without the network. */
export type GroupEntry = {
  id: string
  name: string
  createdAt?: string
  memberCount?: number
  avatarUpdatedAt?: string | null
  /** False once the server's full list no longer has it (left / removed). Its name is still kept for the old chat. */
  member: boolean
  /** When this entry was last confirmed by the server (ms). */
  seenAt: number
}
export type GroupDirectory = Record<string, GroupEntry>

type ServerGroup = { id: string; name?: string | null; createdAt?: string; memberCount?: number; avatarUpdatedAt?: string | null }

function entryOf(g: ServerGroup, prev: GroupEntry | undefined, now: number): GroupEntry {
  return {
    id: g.id,
    // A blank name from the server never wipes a known one.
    name: (g.name ?? '').trim() || prev?.name || '',
    createdAt: g.createdAt ?? prev?.createdAt,
    memberCount: g.memberCount ?? prev?.memberCount,
    avatarUpdatedAt: g.avatarUpdatedAt !== undefined ? g.avatarUpdatedAt : prev?.avatarUpdatedAt,
    member: true,
    seenAt: now
  }
}

/**
 * Merge the server's "my groups" list into the local directory. Nothing is ever deleted: a failed
 * fetch never gets here, and a group missing from a COMPLETE list (fewer than a page) is only marked
 * `member: false` so its chat keeps its name. A partial list (exactly a full page) marks nothing.
 * Returns the same object when nothing changed (no needless re-render or disk write).
 */
export function mergeServerGroups(prev: GroupDirectory, list: ServerGroup[], complete: boolean, now: number): GroupDirectory {
  let next: GroupDirectory | null = null
  const ids = new Set<string>()
  for (const g of list) {
    if (!g?.id) continue
    ids.add(g.id)
    const e = entryOf(g, prev[g.id], now)
    if (!sameEntry(prev[g.id], e)) { next ??= { ...prev }; next[g.id] = e }
  }
  if (complete) {
    for (const [id, e] of Object.entries(prev)) {
      if (ids.has(id) || !e.member) continue
      next ??= { ...prev }
      next[id] = { ...e, member: false }
    }
  }
  return next ?? prev
}

/** One group fetched on its own (group info, a lookup for an unknown chat): update just that one. */
export function mergeOneGroup(prev: GroupDirectory, g: ServerGroup, now: number): GroupDirectory {
  if (!g?.id) return prev
  const e = entryOf(g, prev[g.id], now)
  return sameEntry(prev[g.id], e) ? prev : { ...prev, [g.id]: e }
}

function sameEntry(a: GroupEntry | undefined, b: GroupEntry): boolean {
  // seenAt alone changing is not worth a write/re-render.
  return !!a && a.name === b.name && a.createdAt === b.createdAt && a.memberCount === b.memberCount && a.avatarUpdatedAt === b.avatarUpdatedAt && a.member === b.member
}

/** The group's name for the list: the server's current list, then the saved copy, then the generic fallback. */
export function groupNameFrom(id: string, live: ServerGroup[] | undefined, dir: GroupDirectory, fallback: string): string {
  const fromLive = live?.find((g) => g.id === id)?.name?.trim()
  return fromLive || dir[id]?.name || fallback
}

/** Groups to list even without messages (just created / just added): every group the user is still in. */
export function memberGroups(dir: GroupDirectory, live: ServerGroup[] | undefined): { id: string; createdAt?: string }[] {
  const out = new Map<string, { id: string; createdAt?: string }>()
  for (const e of Object.values(dir)) if (e.member) out.set(e.id, { id: e.id, createdAt: e.createdAt })
  for (const g of live ?? []) if (g?.id) out.set(g.id, { id: g.id, createdAt: g.createdAt ?? out.get(g.id)?.createdAt })
  return [...out.values()]
}

/** Group chats in the list whose name we don't know at all yet (worth one lookup each when online). */
export function unknownGroupIds(groupIds: string[], live: ServerGroup[] | undefined, dir: GroupDirectory): string[] {
  return [...new Set(groupIds)].filter((id) => !live?.some((g) => g.id === id && (g.name ?? '').trim()) && !dir[id]?.name)
}

/** Parse what was saved on disk; anything malformed is dropped rather than crashing the list. */
export function parseDirectory(raw: string | null): GroupDirectory {
  if (!raw) return {}
  try {
    const v = JSON.parse(raw) as unknown
    if (!v || typeof v !== 'object') return {}
    const out: GroupDirectory = {}
    for (const [id, e] of Object.entries(v as Record<string, Partial<GroupEntry>>)) {
      if (!e || typeof e !== 'object' || typeof e.name !== 'string') continue
      out[id] = { id, name: e.name, createdAt: e.createdAt, memberCount: e.memberCount, avatarUpdatedAt: e.avatarUpdatedAt, member: e.member !== false, seenAt: typeof e.seenAt === 'number' ? e.seenAt : 0 }
    }
    return out
  } catch { return {} }
}
