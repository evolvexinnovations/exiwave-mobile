// Pure chat helpers for the 16 Nov tester round (no React Native imports, unit-tested under node).
import type { CallView } from '../../modules/types'
import { isMissedCall } from '../calls/callHistory'

// ---------------------------------------------------------------- edit window (row 6)

/** Like WhatsApp: your own message can be edited for 15 minutes after it was sent. */
export const EDIT_WINDOW_MS = 15 * 60_000

/** Rich kinds whose `text` isn't a free message (polls, events, business replies…): never editable as text. */
const NOT_TEXT_KINDS = new Set(['location', 'contact', 'poll', 'event', 'system', 'bmenu', 'bbuttons', 'bproducts', 'bcard', 'bselect', 'bask'])

export function canEditMessage(
  m: { fromMe: boolean; deleted?: boolean; undecryptable?: boolean; state?: string; sentAt: string; body: { text?: string; kind?: string; sticker?: boolean; viewOnce?: boolean } },
  now: number
): boolean {
  if (!m.fromMe || m.deleted || m.undecryptable || !m.body.text || m.body.sticker || m.body.viewOnce) return false
  if (m.body.kind && NOT_TEXT_KINDS.has(m.body.kind)) return false
  if (m.state === 'sending' || m.state === 'failed') return false
  const at = Date.parse(m.sentAt)
  return Number.isFinite(at) && now - at <= EDIT_WINDOW_MS
}

// ---------------------------------------------------------------- reply quote (row 5)

/** A reply carries only a short quote of the original (a 40,000-character quote made the reply itself too big to send). */
export const QUOTE_MAX = 300
export function quoteSnippet(text: string, max = QUOTE_MAX): string {
  const chars = [...text]
  return chars.length <= max ? text : chars.slice(0, max - 1).join('') + '…'
}

// ---------------------------------------------------------------- jump to latest (row 49)

/** Show the floating ↓ button once the visible bottom is this far above the end of the chat. */
export const JUMP_BUTTON_PX = 240
export function showJumpButton(distanceFromEnd: number): boolean {
  return Number.isFinite(distanceFromEnd) && distanceFromEnd > JUMP_BUTTON_PX
}
/** New incoming messages since the person scrolled away (the badge on the ↓ button). */
export function unreadSince(messages: readonly { id: string; fromMe: boolean; deleted?: boolean; body: { kind?: string } }[], seenIds: ReadonlySet<string>): number {
  let n = 0
  for (const m of messages) if (!m.fromMe && !m.deleted && m.body.kind !== 'system' && !seenIds.has(m.id)) n++
  return n
}
export function badgeText(n: number): string { return n > 99 ? '99+' : String(n) }

// ---------------------------------------------------------------- who reacted (row 68)

export interface ReactionRow { userId: string; emoji: string; mine: boolean }
/** Everyone's reaction, yours first (WhatsApp lists "You" at the top), then grouped by emoji. */
export function reactionRows(reactions: Record<string, string> | undefined, myId: string | null | undefined): ReactionRow[] {
  const rows = Object.entries(reactions ?? {}).filter(([, e]) => !!e).map(([userId, emoji]) => ({ userId, emoji, mine: !!myId && userId === myId }))
  const order = reactionTabs(reactions).map((t) => t.emoji)
  return rows.sort((a, b) => (a.mine === b.mine ? order.indexOf(a.emoji) - order.indexOf(b.emoji) : a.mine ? -1 : 1))
}
/**
 * The name shown for someone who reacted: the looked-up name (saved name, address book, number, "~ their name"),
 * unless that lookup is still loading ("…") or found nothing ("ExiWave user"), when the chat's own name for them is
 * used if it has a better one. 6 Dec fix (names were missing in the sheet).
 */
export function reactorName(lookedUp: string, chatName: string, placeholders: readonly string[] = ['…', 'ExiWave user', '']): string {
  const weak = (n: string) => placeholders.includes(n.trim())
  if (!weak(lookedUp)) return lookedUp
  if (!weak(chatName)) return chatName
  return lookedUp.trim() ? lookedUp : chatName
}

/** The emoji tabs of the sheet: most used first. */
export function reactionTabs(reactions: Record<string, string> | undefined): { emoji: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const e of Object.values(reactions ?? {})) if (e) counts.set(e, (counts.get(e) ?? 0) + 1)
  return [...counts.entries()].map(([emoji, count]) => ({ emoji, count })).sort((a, b) => b.count - a.count)
}

// ---------------------------------------------------------------- call cards in the chat (row 76)

export type CallDirection = 'incoming' | 'outgoing' | 'missed' | 'noAnswer'
export interface CallCard { id: string; at: string; media: 'AUDIO' | 'VIDEO'; direction: CallDirection; durationMs: number; group?: boolean }

/** The 1:1 calls with `peerId` that have ended, as chat cards (oldest first, placed at the call's start time). */
export function callCardsFor(calls: readonly CallView[] | undefined, peerId: string, myId: string | null | undefined): CallCard[] {
  if (!calls?.length || !peerId) return []
  const out: CallCard[] = []
  for (const c of calls) {
    const peer = c.outgoing ? c.calleeId : c.callerId
    if (peer !== peerId || (myId && peer === myId)) continue
    if (c.state !== 'ENDED' && !c.endedAt) continue
    if (!Number.isFinite(Date.parse(c.createdAt))) continue
    const answeredAt = c.connectedAt ?? c.acceptedAt
    const answered = !!answeredAt
    const direction: CallDirection = c.outgoing ? (answered ? 'outgoing' : 'noAnswer') : isMissedCall(c) ? 'missed' : 'incoming'
    const start = answeredAt ? Date.parse(answeredAt) : NaN
    const end = c.endedAt ? Date.parse(c.endedAt) : NaN
    const durationMs = answered && Number.isFinite(start) && Number.isFinite(end) && end > start ? end - start : 0
    out.push({ id: c.id, at: c.createdAt, media: c.media, direction, durationMs })
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/** "0:42", "12:05", "1:02:09" */
export function callDurationLabel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`
}

export const CALL_CARD_PREFIX = 'call:'
export function isCallCardId(id: string): boolean { return id.startsWith(CALL_CARD_PREFIX) }

// ---------------------------------------------------------------- admin-only groups (row 105)

/** In a group where only admins may send, a plain member gets the notice instead of the message box. */
export function sendBlockedByAdmins(group: { onlyAdminsPost?: boolean; myRole?: string | null } | null | undefined): boolean {
  if (!group?.onlyAdminsPost) return false
  return group.myRole !== 'ADMIN' && group.myRole !== 'OWNER'
}
