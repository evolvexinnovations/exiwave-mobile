/**
 * 6 Dec (owner list: "@mentions and a Mentions filter"): the chats where someone mentioned me (my @name or
 * @everyone) in the last 30 days, newest mention first, with how many mentions are still unread.
 * Pure (tested in test/owner-1206.test.ts).
 */
type M = { id?: string; senderId?: string; fromMe: boolean; sentAt: string; deleted?: boolean; state?: string; body: { mentions?: string[]; mentionAll?: boolean } }
const DAY = 86_400_000

export function mentionedChats(byConversation: Record<string, readonly M[]>, myId: string | null | undefined, now: number): { key: string; lastAt: number; unread: number }[] {
  if (!myId) return []
  const me = myId.toLowerCase()
  const out: { key: string; lastAt: number; unread: number }[] = []
  for (const [key, list] of Object.entries(byConversation)) {
    let lastAt = 0, unread = 0
    for (const m of list) {
      if (m.fromMe || m.deleted) continue
      const hit = !!m.body.mentionAll || (m.body.mentions ?? []).some((u) => u.toLowerCase() === me)
      if (!hit) continue
      const t = Date.parse(m.sentAt)
      if (!Number.isFinite(t) || now - t > 30 * DAY) continue
      if (t > lastAt) lastAt = t
      // 17 Dec (TC18): same rule as the chat's unread count (an incoming message not yet read is 'delivered').
      if (m.state === 'delivered') unread++
    }
    if (lastAt > 0) out.push({ key, lastAt, unread })
  }
  return out.sort((a, b) => b.lastAt - a.lastAt)
}

/**
 * 15 Dec (owner): the Mentions tab lists the MESSAGES where I was mentioned (who, where, what they said),
 * newest first — not the whole chats. Same rules as above: not mine, not deleted, last 30 days.
 */
export function mentionMessages<T extends M>(byConversation: Record<string, readonly T[]>, myId: string | null | undefined, now: number, limit = 300): { key: string; msg: T; at: number; unread: boolean }[] {
  if (!myId) return []
  const me = myId.toLowerCase()
  const out: { key: string; msg: T; at: number; unread: boolean }[] = []
  for (const [key, list] of Object.entries(byConversation)) {
    for (const m of list) {
      if (m.fromMe || m.deleted) continue
      if (!(m.body.mentionAll || (m.body.mentions ?? []).some((u) => u.toLowerCase() === me))) continue
      const t = Date.parse(m.sentAt)
      if (!Number.isFinite(t) || now - t > 30 * DAY) continue
      out.push({ key, msg: m, at: t, unread: m.state !== 'read' })
    }
  }
  return out.sort((a, b) => b.at - a.at).slice(0, limit)
}
