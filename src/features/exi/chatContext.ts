import { useMessageStore, type ChatMessage } from '../chat/messageStore'
import { useAppPrefs } from '../../core/prefs/appPrefs'

/**
 * Builds the CHAT SNAPSHOT Exi answers from. Chats are end-to-end encrypted, so the server never has
 * them: this runs on the phone over the local message store and sends only what the question needs.
 *
 *   - always: a one-line index of recent chats/groups (name, unread count, last message)
 *   - if the question names a chat or group: the last 40 messages of that chat
 *   - if the question is about "unread" / "missed" / "what happened": every unread message
 *   - otherwise: the last few messages of the 6 most recent chats
 *
 * Hard cap ~11 KB. Nothing is sent when the user switched "Exi can read my chats" off.
 */
export type NameResolver = { user: (id: string) => string; group: (id: string) => string }

const CAP = 11_000
const UNREAD_WORDS = /unread|missed|what('?s| is| did i) (new|miss)|catch me up|what happened|summar|recap|new messages|పెండింగ్|చదవని|படிக்காத|अपठित|नया क्या/i

function when(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (sameDay) return time
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return `yesterday ${time}`
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`
}

function describe(m: ChatMessage): string {
  if (m.deleted) return '(deleted message)'
  if (m.undecryptable) return '(message could not be decrypted)'
  const b = m.body
  if (b.transferId) {
    const kind = b.mimeType?.startsWith('image/') ? (b.sticker ? 'sticker' : 'photo') : b.mimeType?.startsWith('video/') ? 'video' : b.mimeType?.startsWith('audio/') ? (b.durationMs ? 'voice note' : 'audio') : `file ${b.fileName ?? ''}`.trim()
    return b.text ? `[${kind}] ${b.text}` : `[${kind}]`
  }
  return (b.text ?? '').replace(/\s+/g, ' ').slice(0, 400)
}

function line(m: ChatMessage, kind: 'direct' | 'group', names: NameResolver): string {
  const who = m.fromMe ? 'me' : kind === 'group' ? names.user(m.senderId) : names.user(m.senderId)
  return `[${who} ${when(m.sentAt)}] ${describe(m)}`
}

function norm(s: string): string { return s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim() }

export function buildChatSnapshot(question: string, names: NameResolver): string | undefined {
  if (!useAppPrefs.getState().exiChatAccess) return undefined
  const bc = useMessageStore.getState().byConversation
  const convs = Object.entries(bc)
    .map(([key, msgs]) => {
      const [kind, peerId] = key.split(':') as ['direct' | 'group', string]
      const sorted = [...msgs].filter((m) => !m.body.target).sort((a, b) => a.sentAt.localeCompare(b.sentAt))
      const last = sorted[sorted.length - 1]
      const unread = sorted.filter((m) => !m.fromMe && m.state === 'delivered')
      const name = kind === 'group' ? names.group(peerId) : names.user(peerId)
      return { key, kind, peerId, name, sorted, last, unread }
    })
    .filter((c) => c.last && c.peerId)
    .sort((a, b) => (b.last!.sentAt).localeCompare(a.last!.sentAt))
  if (convs.length === 0) return undefined

  const q = norm(question)
  const out: string[] = []

  // 1. index
  out.push('## Recent chats (newest first)')
  for (const c of convs.slice(0, 25)) {
    out.push(`- ${c.name} (${c.kind === 'group' ? 'group' : 'chat'}${c.unread.length ? `, ${c.unread.length} unread` : ''}) last ${when(c.last!.sentAt)}: ${describe(c.last!).slice(0, 80)}`)
  }

  // 2. the chat(s) the question names
  const named = convs.filter((c) => {
    const n = norm(c.name)
    if (!n || n === 'exiwave user' || n === '…') return false
    return n.split(' ').some((w) => w.length >= 3 && q.includes(w))
  }).slice(0, 2)
  for (const c of named) {
    out.push(`\n## ${c.name} (${c.kind === 'group' ? 'group' : 'chat'}) — last ${Math.min(40, c.sorted.length)} messages`)
    for (const m of c.sorted.slice(-40)) out.push(line(m, c.kind, names))
  }

  // 3. unread focus
  if (named.length === 0 && UNREAD_WORDS.test(question)) {
    const withUnread = convs.filter((c) => c.unread.length > 0)
    if (withUnread.length === 0) out.push('\n## Unread: none — everything is read.')
    for (const c of withUnread.slice(0, 10)) {
      out.push(`\n## Unread in ${c.name} (${c.kind})`)
      for (const m of c.unread.slice(-25)) out.push(line(m, c.kind, names))
    }
  }

  // 4. general: a little of the latest chats so "what did X say" style questions without an exact name still work
  if (named.length === 0) {
    for (const c of convs.slice(0, 6)) {
      out.push(`\n## ${c.name} (${c.kind}) — latest`)
      for (const m of c.sorted.slice(-6)) out.push(line(m, c.kind, names))
    }
  }

  let text = out.join('\n')
  if (text.length > CAP) text = text.slice(0, CAP) + '\n…(truncated)'
  return text
}
