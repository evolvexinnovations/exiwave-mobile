import type { ForwardTarget } from '../chat/parityUi'

/**
 * 5 Dec (owner, WhatsApp "Send to…" screenshot): sharing from the gallery opens a list with My status first,
 * then "Frequently contacted" (the chats I sent most to in the last 30 days), then "Recent chats" (newest first),
 * then everyone else. Each chat appears once. Pure (tested in test/share-1205.test.ts).
 */
export type ChatActivity = { kind: 'direct' | 'group'; id: string; lastAt: number; sentByMe30d: number }

export const FREQUENT_MAX = 5
export const RECENT_MAX = 15
const DAY = 24 * 3600 * 1000

/** Per chat: when the last message was, and how many I sent in the last 30 days. */
export function activityOf(byConversation: Record<string, readonly { fromMe: boolean; sentAt: string }[]>, now: number): ChatActivity[] {
  const out: ChatActivity[] = []
  for (const [key, msgs] of Object.entries(byConversation)) {
    const i = key.indexOf(':')
    const kind = key.slice(0, i), id = key.slice(i + 1)
    if ((kind !== 'direct' && kind !== 'group') || !id || msgs.length === 0) continue
    let lastAt = 0, mine = 0
    for (const m of msgs) {
      const t = Date.parse(m.sentAt)
      if (!Number.isFinite(t)) continue
      if (t > lastAt) lastAt = t
      if (m.fromMe && now - t <= 30 * DAY) mine++
    }
    if (lastAt > 0) out.push({ kind, id: id.toLowerCase(), lastAt, sentByMe30d: mine })
  }
  return out
}

export function sendToSections(targets: readonly ForwardTarget[], activity: readonly ChatActivity[], query = ''): { frequent: ForwardTarget[]; recent: ForwardTarget[]; others: ForwardTarget[] } {
  const k = (x: { kind: string; id: string }) => `${x.kind}:${x.id.toLowerCase()}`
  const byKey = new Map(targets.map((t) => [k(t), t]))
  const q = query.trim().toLocaleLowerCase()
  if (q) return { frequent: [], recent: [], others: targets.filter((t) => t.name.toLocaleLowerCase().includes(q)) }
  const used = new Set<string>()
  const pick = (list: readonly ChatActivity[], max: number) => {
    const res: ForwardTarget[] = []
    for (const a of list) {
      if (res.length >= max) break
      const t = byKey.get(k(a))
      if (!t || used.has(k(a))) continue
      used.add(k(a)); res.push(t)
    }
    return res
  }
  const frequent = pick([...activity].filter((a) => a.sentByMe30d > 0).sort((a, b) => b.sentByMe30d - a.sentByMe30d || b.lastAt - a.lastAt), FREQUENT_MAX)
  const recent = pick([...activity].sort((a, b) => b.lastAt - a.lastAt), RECENT_MAX)
  const others = targets.filter((t) => !used.has(k(t))).sort((a, b) => a.name.localeCompare(b.name))
  return { frequent, recent, others }
}

/** What can go to My status from a share: photos and videos (one status each), or the text alone. */
export function statusPartsOf(files: readonly { mime: string }[], text: string | null): { media: number; text: boolean } {
  const media = files.filter((f) => f.mime.startsWith('image/') || f.mime.startsWith('video/')).length
  return { media, text: media === 0 && !!text?.trim() }
}
