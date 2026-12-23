import type { ChatMessage } from '../../features/chat/messageStore'

/**
 * "Read on another of my devices" (server system envelope `read-self`): when the web (or another phone)
 * reads a chat, this device is told which incoming envelopes were read, so its unread count clears too.
 * The payload is server-made base64 JSON `{ items: [{ envelopeId }] }` — not end-to-end encrypted, and
 * it names only envelope ids. Pure: no I/O.
 */
export const READ_SELF = 'read-self'

export function parseReadSelf(json: string | null | undefined): string[] {
  if (!json) return []
  try {
    const p = JSON.parse(json) as { items?: { envelopeId?: unknown }[] }
    if (!p || !Array.isArray(p.items)) return []
    return p.items.map((i) => i?.envelopeId).filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64).slice(0, 500)
  } catch { return [] }
}

/** Marks those incoming messages read here (no READ is sent back: the other device already told the sender). */
export function applyReadElsewhere(byConversation: Record<string, ChatMessage[]>, envelopeIds: Iterable<string>): { next: Record<string, ChatMessage[]>; matched: number } {
  const ids = new Set(envelopeIds)
  if (!ids.size) return { next: byConversation, matched: 0 }
  let next = byConversation
  let matched = 0
  for (const [key, msgs] of Object.entries(byConversation)) {
    let changed = false
    const out = msgs.map((m) => {
      if (m.fromMe || !m.envelopeId || !ids.has(m.envelopeId) || m.state === 'read') return m
      changed = true; matched++
      return { ...m, state: 'read' as const }
    })
    if (changed) { if (next === byConversation) next = { ...byConversation }; next[key] = out }
  }
  return { next, matched }
}
