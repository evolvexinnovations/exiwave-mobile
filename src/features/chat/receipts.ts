// Pure per-member receipt bookkeeping (no React Native) so it can be unit-tested.
export type Receipts = Record<string, { state: 'delivered' | 'read'; at?: string }>

/** Merge one member's receipt: states only move forward (delivered → read) and a known read time is kept. */
export function mergeReceipt(prev: Receipts | undefined, userId: string, state: 'delivered' | 'read', at?: string): Receipts {
  const cur = prev?.[userId]
  if (cur?.state === 'read' && state === 'delivered') return prev!
  return { ...(prev ?? {}), [userId]: { state, ...(at ? { at } : cur?.at ? { at: cur.at } : {}) } }
}

/**
 * 23 Dec (owner: "in group seen by name"): the line under my latest group / circle message — the members who read it,
 * newest reader first: "Seen by Rahul, Priya +3", or "Seen by everyone" once every other member has. Only what the
 * server reported (the group's "read receipts" setting and each member's privacy decide that). null = nobody yet.
 */
export function seenByLine(receipts: Receipts | undefined, myId: string | null, nameOf: (id: string) => string, otherMembers: number | undefined,
  t: { seenBy: string; everyone: string; more: string }, shown = 2): string | null {
  const readers = Object.entries(receipts ?? {})
    .filter(([uid, v]) => uid !== myId && v.state === 'read')
    .sort((a, b) => (b[1].at ?? '').localeCompare(a[1].at ?? ''))
    .map(([uid]) => uid)
  if (readers.length === 0) return null
  if (otherMembers !== undefined && otherMembers > 0 && readers.length >= otherMembers) return t.everyone
  const names = readers.slice(0, shown).map((id) => nameOf(id).split(' ')[0] || nameOf(id))
  const extra = readers.length - names.length
  return t.seenBy.replace('{names}', names.join(', ') + (extra > 0 ? ' ' + t.more.replace('{n}', String(extra)) : ''))
}

/** The id of my newest own message that the "Seen by" line belongs under (newest first list). */
export function lastOwnMessageId(newestFirst: readonly { id: string; fromMe: boolean; deleted?: boolean; body: { kind?: string } }[]): string | null {
  for (const m of newestFirst) if (m.fromMe && !m.deleted && m.body.kind !== 'system') return m.id
  return null
}
