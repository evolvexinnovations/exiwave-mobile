// Pure (no React Native): apply delivery/read receipts to the sender's own messages (the ticks).
import type { ChatMessage } from '../../features/chat/messageStore'
import { mergeReceipt } from '../../features/chat/receipts'

export type ReceiptItem = { envelopeId: string; clientMessageId?: string; recipientId?: string; want: 'read' | 'delivered'; at?: string; receivedAt: number }

const rank: Record<ChatMessage['state'], number> = { sending: 0, failed: 0, sent: 1, delivered: 2, read: 3 }

/** Decode one receipt payload (already JSON-parsed) into an item, or null when it isn't one. */
export function receiptItemOf(p: { envelopeId?: string; clientMessageId?: string; recipientId?: string; state?: string; at?: string } | null | undefined, now: number): ReceiptItem | null {
  if (!p?.envelopeId || !p.state) return null
  const want = p.state === 'READ' ? 'read' : p.state === 'PERSISTED' || p.state === 'DELIVERED' ? 'delivered' : null
  if (!want) return null
  return { envelopeId: p.envelopeId, clientMessageId: p.clientMessageId || undefined, recipientId: p.recipientId, want, at: p.at, receivedAt: now }
}

/**
 * Apply receipts. A receipt finds its message by envelope id OR by the message's own id (the
 * server's receipt carries `clientMessageId`): when the other phone is online it can acknowledge
 * before this phone has even stored the envelope id from the send response — matching by envelope id
 * only, such a receipt was thrown away and the message stayed at one grey tick for ever.
 * Ticks only move forward (sent → delivered → read). Group messages turn "read" only once every
 * other member has read them (`groupOthers` = members other than me, 0 = unknown → never "read").
 * Returns the new map (same object when nothing changed) and the receipts that matched nothing yet.
 */
export function applyReceiptItems(byConversation: Record<string, ChatMessage[]>, items: ReceiptItem[], groupOthers: (groupId: string) => number): { next: Record<string, ChatMessage[]>; unmatched: ReceiptItem[] } {
  if (!items.length) return { next: byConversation, unmatched: [] }
  const byEnv = new Map<string, ReceiptItem[]>()
  const byCid = new Map<string, ReceiptItem[]>()
  for (const it of items) {
    ;(byEnv.get(it.envelopeId) ?? byEnv.set(it.envelopeId, []).get(it.envelopeId)!).push(it)
    if (it.clientMessageId) (byCid.get(it.clientMessageId) ?? byCid.set(it.clientMessageId, []).get(it.clientMessageId)!).push(it)
  }
  const used = new Set<ReceiptItem>()
  let next: Record<string, ChatMessage[]> | null = null
  for (const [key, arr] of Object.entries(byConversation)) {
    const isGroup = key.startsWith('group:')
    let changed = false
    const out = arr.map((m) => {
      if (!m.fromMe) return m
      const rs = [...new Set([...((m.envelopeId && byEnv.get(m.envelopeId)) || []), ...(byCid.get(m.id) ?? [])])]
      if (!rs.length) return m
      let cur = m
      for (const r of rs) {
        used.add(r)
        if (isGroup && r.recipientId) {
          const receipts = mergeReceipt(cur.receipts, r.recipientId, r.want, r.at)
          const others = groupOthers(key.slice(6))
          const readers = Object.values(receipts).filter((x) => x.state === 'read').length
          const state: ChatMessage['state'] = others > 0 && readers >= others ? 'read' : 'delivered'
          cur = { ...cur, receipts, state: rank[cur.state] < rank[state] ? state : cur.state }
        } else if (rank[cur.state] < rank[r.want]) {
          cur = { ...cur, state: r.want }
        }
      }
      // A receipt for a message that is still "sending" means the server has it: it also has an id now.
      if (cur !== m && !cur.envelopeId && rs[0]) cur = { ...cur, envelopeId: rs[0].envelopeId }
      if (cur !== m) changed = true
      return cur
    })
    if (changed) { next ??= { ...byConversation }; next[key] = out }
  }
  return { next: next ?? byConversation, unmatched: items.filter((it) => !used.has(it)) }
}

/** Receipts not matched yet are kept a while (the message may still be loading from disk / sending). */
export const PENDING_RECEIPT_MS = 10 * 60_000
export function keepPending(pending: ReceiptItem[], now: number, max = 500): ReceiptItem[] {
  return pending.filter((p) => now - p.receivedAt < PENDING_RECEIPT_MS).slice(-max)
}

/** Never let a later "sent" (the send response) undo ticks a receipt already moved forward. */
export function forwardState(current: ChatMessage['state'], patch: ChatMessage['state'] | undefined): ChatMessage['state'] | undefined {
  if (!patch) return patch
  if (patch === 'sent' && rank[current] > rank.sent) return current
  // 29 Dec (owner: "sent and received by the user but still Tap to retry"): the other phone's receipt can arrive
  // while our send request is still waiting; when that request then times out, "failed" must not undo the ticks.
  if ((patch === 'failed' || patch === 'sending') && rank[current] >= rank.delivered) return current
  return patch
}
