import { useMessageStore, type ChatMessage } from './messageStore'
import { localFile, deleteLocal, localStoreBytes } from './localMedia'

/**
 * Per-chat storage usage (WhatsApp "Manage storage" style). Media bytes are the real on-disk size of
 * every attachment this chat holds in the permanent media store; text bytes are the stored message
 * payloads. Computed on demand (cheap: one stat per attachment) — never cached across sessions.
 */
export type ConversationUsage = {
  key: string
  kind: 'direct' | 'group'
  peerId: string
  messages: number
  mediaFiles: number
  mediaBytes: number
  textBytes: number
  bytes: number
  lastAt: string
}

function fileBytes(m: ChatMessage): number {
  const tid = m.body.transferId
  if (!tid) return 0
  try { const f = localFile(tid, m.body.fileName); return f.exists ? (f.size ?? 0) : 0 } catch { return 0 }
}

export function usageFor(key: string, msgs: ChatMessage[] = useMessageStore.getState().byConversation[key] ?? []): ConversationUsage {
  const [kind, peerId] = key.split(':') as ['direct' | 'group', string]
  let mediaFiles = 0, mediaBytes = 0, textBytes = 0, lastAt = ''
  for (const m of msgs) {
    const b = fileBytes(m)
    if (b > 0) { mediaFiles++; mediaBytes += b }
    textBytes += (m.body.text?.length ?? 0) * 2 + 160 // payload + JSON/row overhead estimate
    if (m.sentAt > lastAt) lastAt = m.sentAt
  }
  return { key, kind, peerId, messages: msgs.length, mediaFiles, mediaBytes, textBytes, bytes: mediaBytes + textBytes, lastAt }
}

/** Every conversation, largest first. */
export function allUsage(): ConversationUsage[] {
  const bc = useMessageStore.getState().byConversation
  return Object.entries(bc)
    .filter(([key, msgs]) => msgs.length > 0 && key.split(':')[1])
    .map(([key, msgs]) => usageFor(key, msgs))
    .sort((a, b) => b.bytes - a.bytes)
}

export type StorageTotals = { chats: number; messages: number; mediaBytes: number; textBytes: number; bytes: number; storeBytes: number }

export function totals(list: ConversationUsage[] = allUsage()): StorageTotals {
  const t = list.reduce((acc, u) => ({ chats: acc.chats + 1, messages: acc.messages + u.messages, mediaBytes: acc.mediaBytes + u.mediaBytes, textBytes: acc.textBytes + u.textBytes }), { chats: 0, messages: 0, mediaBytes: 0, textBytes: 0 })
  // storeBytes also counts files whose messages were already deleted (orphans) — shown as "other".
  const storeBytes = localStoreBytes()
  return { ...t, bytes: t.mediaBytes + t.textBytes, storeBytes }
}

/** Delete this chat's downloaded media from the phone. Messages stay (they'll show "tap to download"). */
export function clearConversationMedia(key: string): { files: number; bytes: number } {
  const msgs = useMessageStore.getState().byConversation[key] ?? []
  let files = 0, bytes = 0
  for (const m of msgs) {
    const b = fileBytes(m)
    if (b > 0 && m.body.transferId) { deleteLocal(m.body.transferId, m.body.fileName); files++; bytes += b }
  }
  return { files, bytes }
}

/** Size in a friendly unit: B / KB / MB / GB. */
export function fmtBytes(n: number): string {
  if (!n) return '0 KB'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}


/** "Used by 1 chat" / "Used by 3 chats" (phone, 2 Dec: it said "1 chats"). Pure. */
export function usedByLabel(n: number, many: string, one: string): string {
  return (n === 1 ? one : many).replace('{n}', String(n))
}
