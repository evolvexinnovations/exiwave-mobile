// Pure (no React Native imports) so tests can load it.

/** 17 Dec (owner's Circle UI): the Circle list's search and filter button. */
export type CircleFilter = 'all' | 'owned' | 'joined'

export function filterCircles<T extends { name: string; description?: string | null; myRole?: string | null }>(list: T[], q: string, f: CircleFilter): T[] {
  const needle = q.trim().toLowerCase()
  return list.filter((c) =>
    (f === 'all' || (f === 'owned' ? c.myRole === 'OWNER' : c.myRole !== 'OWNER')) &&
    (!needle || c.name.toLowerCase().includes(needle) || (c.description ?? '').toLowerCase().includes(needle)))
}
