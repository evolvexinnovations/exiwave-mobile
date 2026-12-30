/**
 * Targets in the Forward picker. Pure; tested in test/r1201-qa348.test.ts.
 * "Message yourself" comes first (phone, 2 Dec: it wasn't offered at all), then groups, then contacts.
 * Blocked contacts and your own contact row (if you saved yourself) are left out.
 */
export type ForwardTarget = { kind: 'direct' | 'group'; id: string; name: string }

export function forwardTargets(o: {
  myId: string | null
  selfName: string
  groups: { id: string; name: string }[]
  contacts: { userId: string; blocked: boolean; name: string }[]
}): ForwardTarget[] {
  const out: ForwardTarget[] = []
  if (o.myId) out.push({ kind: 'direct', id: o.myId, name: o.selfName })
  for (const g of o.groups) out.push({ kind: 'group', id: g.id, name: g.name })
  for (const c of o.contacts) if (!c.blocked && c.userId !== o.myId) out.push({ kind: 'direct', id: c.userId, name: c.name })
  return out
}
