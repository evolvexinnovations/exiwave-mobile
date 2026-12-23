/** Pure rules for the multi-select people picker (21 Dec, tester row 1). */
export type Person = { userId: string; name: string; phone?: string | null }

/** People matching the search (name or number digits), in the given order. */
export function matchPeople<P extends Person>(people: readonly P[], q: string): P[] {
  const s = q.trim().toLowerCase()
  if (!s) return [...people]
  const digits = s.replace(/\D/g, '')
  return people.filter((p) => p.name.toLowerCase().includes(s) || (digits.length >= 3 && (p.phone ?? '').replace(/\D/g, '').includes(digits)))
}

/** True when every visible person is picked (and there is at least one). */
export function allPicked(visible: readonly Person[], picked: ReadonlySet<string>): boolean {
  return visible.length > 0 && visible.every((p) => picked.has(p.userId))
}

/** "Select all": picks every visible person; if they are all picked already, un-picks them. Others stay as they are. */
export function toggleAll(visible: readonly Person[], picked: ReadonlySet<string>): Set<string> {
  const next = new Set(picked)
  if (allPicked(visible, picked)) for (const p of visible) next.delete(p.userId)
  else for (const p of visible) next.add(p.userId)
  return next
}

export function toggleOne(picked: ReadonlySet<string>, userId: string): Set<string> {
  const next = new Set(picked)
  if (next.has(userId)) next.delete(userId); else next.add(userId)
  return next
}

/** The people that can be offered: not already in, not blocked, not the official account, each once. */
export function candidates<C extends { userId: string; blocked?: boolean }>(contacts: readonly C[], exclude: Iterable<string>, officialId?: string): C[] {
  const out = new Set(exclude)
  const seen = new Set<string>()
  return contacts.filter((c) => {
    if (!c.userId || c.blocked || c.userId === officialId || out.has(c.userId) || seen.has(c.userId)) return false
    seen.add(c.userId); return true
  })
}
