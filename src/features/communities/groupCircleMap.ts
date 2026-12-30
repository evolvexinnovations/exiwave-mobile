/** Pure: groupId (lower case) → the first circle that lists it. */
export function groupCircleMap(circles: readonly { id: string; name: string }[], groups: readonly (readonly { groupId?: string; id?: string }[])[]): Map<string, { id: string; name: string }> {
  const out = new Map<string, { id: string; name: string }>()
  circles.forEach((c, i) => {
    for (const g of groups[i] ?? []) {
      const gid = (g.groupId ?? g.id ?? '').toLowerCase()
      if (gid && !out.has(gid)) out.set(gid, { id: c.id, name: c.name })
    }
  })
  return out
}
