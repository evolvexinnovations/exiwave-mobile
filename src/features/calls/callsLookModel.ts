/**
 * 21 Dec (owner's reference Calls screen): day sections (Today / Yesterday / date), an "Unknown" section for
 * callers who aren't your contacts, and the filter set All / Missed / Incoming / Outgoing / Unknown. Pure.
 */
export type CallFilter = 'all' | 'missed' | 'incoming' | 'outgoing' | 'unknown'
export const CALL_FILTERS: CallFilter[] = ['all', 'missed', 'incoming', 'outgoing', 'unknown']

/** 'today' | 'yesterday' | the local date (YYYY-MM-DD) — the section a call falls in. */
export function dayBucket(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'older'
  const key = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  const y = new Date(now); y.setDate(now.getDate() - 1)
  if (key(d) === key(now)) return 'today'
  if (key(d) === key(y)) return 'yesterday'
  return key(d)
}

export type Section<R> = { kind: 'section'; key: string; bucket: string; count?: number; unknown?: boolean } | { kind: 'row'; row: R }

/**
 * Rows (newest first) → list items with a header before each day. With `unknownOf`, callers who aren't
 * contacts are taken out and listed last under one "Unknown" header carrying their count.
 */
export function sectioned<R>(rows: readonly R[], atOf: (r: R) => string, unknownOf?: (r: R) => boolean, now: Date = new Date()): Section<R>[] {
  const known = unknownOf ? rows.filter((r) => !unknownOf(r)) : [...rows]
  const unknown = unknownOf ? rows.filter((r) => unknownOf(r)) : []
  const out: Section<R>[] = []
  let last = ''
  for (const r of known) {
    const b = dayBucket(atOf(r), now)
    if (b !== last) { out.push({ kind: 'section', key: `day:${b}`, bucket: b }); last = b }
    out.push({ kind: 'row', row: r })
  }
  if (unknown.length) {
    out.push({ kind: 'section', key: 'unknown', bucket: 'unknown', count: unknown.length, unknown: true })
    for (const r of unknown) out.push({ kind: 'row', row: r })
  }
  return out
}

/** Up to `max` people to show under Favorites: favourite chats first, then the people you call most. */
export function favoritePeople(favoriteIds: readonly string[], recentPeers: readonly string[], max = 5): string[] {
  const out: string[] = []
  for (const id of [...favoriteIds, ...frequent(recentPeers)]) if (id && !out.includes(id)) { out.push(id); if (out.length >= max) break }
  return out
}
function frequent(ids: readonly string[]): string[] {
  const n = new Map<string, number>()
  for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1)
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id)
}
