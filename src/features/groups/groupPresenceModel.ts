// Pure helpers (no React Native) for online / last seen — 1:1 chats and, since 15 Dec, groups.
export type PresenceKey = 'px.online' | 'px.lastSeenToday' | 'px.lastSeenYesterday' | 'px.lastSeenOn'
export interface MemberPresence { userId: string; online?: boolean | null; lastSeenAt?: string | null }

/** "online" / "last seen today at 10:30" / "last seen yesterday at 9:05" / "last seen 24 Oct"; null when hidden. */
export function presenceLine(online: boolean | null | undefined, lastSeenAt: string | null | undefined, px: (k: PresenceKey) => string,
  locale?: string, now: Date = new Date()): string | null {
  if (online) return px('px.online')
  if (!lastSeenAt) return null
  const d = new Date(lastSeenAt)
  if (isNaN(d.getTime())) return null
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return `${px('px.lastSeenToday')} ${time}`
  if (new Date(now.getTime() - 86400000).toDateString() === d.toDateString()) return `${px('px.lastSeenYesterday')} ${time}`
  return `${px('px.lastSeenOn')} ${d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })}`
}

/**
 * Group chat subtitle while people are online: "Swetha, Kavya online" (first 3 names, then "+2"). Only members
 * whose own privacy lets me see them online count; null when nobody visible is online (show the member line).
 */
export function onlineMembersLine(list: MemberPresence[] | undefined, nameOf: (userId: string) => string, onlineWord: string, max = 3): string | null {
  const on = (list ?? []).filter((p) => p.online === true)
  if (!on.length) return null
  const names = on.slice(0, max).map((p) => nameOf(p.userId))
  const more = on.length - names.length
  return `${names.join(', ')}${more > 0 ? ` +${more}` : ''} · ${onlineWord}`
}
