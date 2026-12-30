// 30 Dec (owner, WhatsApp "Channel admin invite"): the invite travels as a normal (end-to-end encrypted) chat message
// with a link; the chat shows it as a card with "View invite". Pure helpers (tested).
import { findUrls } from '../chat/formatting'

export const ADMIN_INVITE_BASE = 'https://web.exiwave.org/#/channel-admin-invite/'
const RE = /^https:\/\/web\.exiwave\.org\/#\/channel-admin-invite\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

export const adminInviteLink = (inviteId: string) => `${ADMIN_INVITE_BASE}${inviteId}`

export function adminInviteIdOf(body: { text?: string | null; link?: { url: string } | null; transferId?: string | null } | null | undefined): string | null {
  if (!body || body.transferId) return null
  for (const u of [...(body.link?.url ? [body.link.url] : []), ...findUrls(body.text ?? '')]) {
    const m = RE.exec(u.trim())
    if (m) return m[1].toLowerCase()
  }
  return null
}

/** The chat message: a line people can read, then the link the card is built from. */
export function adminInviteMessage(line: string, inviteId: string): string {
  return `${line}\n${adminInviteLink(inviteId)}`
}

/** Whole days left, at least 0 (shown as "Expires in N days"). */
export function daysLeft(expiresAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 86_400_000))
}
