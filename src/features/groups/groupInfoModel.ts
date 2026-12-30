/**
 * Group info layout (6 Dec redesign, WhatsApp-style): quick actions under the photo, then description, media,
 * settings and a members card that shows the first few members with "View all", plus a member search.
 */

/** The round buttons under the group photo. Add only when I may add people; Video only when video calls are on. */
// 28 Dec (tester row 12): Audio, Video, Message — Message opens the group chat (search is in the chat's ⋮ menu).
export type QuickAction = 'audio' | 'video' | 'add' | 'message'
export function quickActions(o: { canAdd: boolean; video: boolean; member: boolean }): QuickAction[] {
  if (!o.member) return ['message']
  return [
    'audio',
    ...(o.video ? (['video'] as const) : []),
    ...(o.canAdd ? (['add'] as const) : []),
    'message',
  ]
}

/** Members shown before "View all". */
export const MEMBERS_PREVIEW = 10

/** Case- and accent-insensitive "name contains query" (also matches a phone-number-like query by digits). */
export function memberMatches(name: string, query: string): boolean {
  const q = fold(query)
  if (!q) return true
  if (fold(name).includes(q)) return true
  const qd = query.replace(/\D/g, '')
  return qd.length >= 3 && name.replace(/\D/g, '').includes(qd)
}
function fold(s: string): string { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim() }

/** Which members to draw: all matches while searching; otherwise the first MEMBERS_PREVIEW unless expanded. */
export function visibleMembers<T>(sorted: readonly T[], nameOf: (m: T) => string, query: string, expanded: boolean): { shown: T[]; more: number } {
  if (query.trim()) {
    const hits = sorted.filter((m) => memberMatches(nameOf(m), query))
    return { shown: hits, more: 0 }
  }
  if (expanded || sorted.length <= MEMBERS_PREVIEW) return { shown: [...sorted], more: 0 }
  return { shown: sorted.slice(0, MEMBERS_PREVIEW), more: sorted.length - MEMBERS_PREVIEW }
}

/** Show the member search box only when the list is long enough to need it. */
export const showMemberSearch = (count: number) => count > MEMBERS_PREVIEW
