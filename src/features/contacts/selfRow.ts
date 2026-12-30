/**
 * 5 Dec (owner): my own number saved in my own phone book shows as "Me (You)" — first, never with Invite, and
 * opening it is "Message yourself" (never "add to contacts"). Pure (tested in test/owner-1206.test.ts).
 */
export function selfFirst<T extends { userId?: string | null }>(rows: readonly T[], myId: string | null | undefined, relabel: (row: T) => T): T[] {
  if (!myId) return [...rows]
  const me = myId.toLowerCase()
  const mine = rows.filter((r) => (r.userId ?? '').toLowerCase() === me).slice(0, 1).map(relabel)
  return [...mine, ...rows.filter((r) => (r.userId ?? '').toLowerCase() !== me)]
}
export function isMe(userId: string | null | undefined, myId: string | null | undefined): boolean {
  return !!userId && !!myId && userId.toLowerCase() === myId.toLowerCase()
}
