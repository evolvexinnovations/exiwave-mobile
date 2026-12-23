/**
 * 12 Dec (owner reference): the home screen's third row - "Dec 2026 ▾ | All Chats ▾  🔍 ⋯". The calendar shows the chats
 * whose latest activity fell in one month (or every date). Pure, unit-tested.
 */
export type MonthPick = { year: number; month: number } // month 0-11
export type MonthOption = MonthPick & { count: number }

type Conv = { key: string; lastMessage?: { sentAt: string } | null }

/** When a chat was last active: its last message, else (a new group) when it was created. Null if unknown. */
export function activityDate(c: Conv, createdAt?: string): Date | null {
  const at = c.lastMessage?.sentAt ?? createdAt
  if (!at) return null
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? null : d
}

/** The months that have chats, newest first, with how many chats each (only months with chats are offered). */
export function monthOptions(convs: readonly Conv[], createdAt: (c: Conv) => string | undefined = () => undefined): MonthOption[] {
  const counts = new Map<string, MonthOption>()
  for (const c of convs) {
    const d = activityDate(c, createdAt(c))
    if (!d) continue
    const k = `${d.getFullYear()}-${d.getMonth()}`
    const o = counts.get(k)
    if (o) o.count++
    else counts.set(k, { year: d.getFullYear(), month: d.getMonth(), count: 1 })
  }
  return [...counts.values()].sort((a, b) => b.year - a.year || b.month - a.month)
}

/** Is this chat's latest activity in the picked month? (No pick = every chat.) */
export function inMonth(c: Conv, pick: MonthPick | null, createdAt?: string): boolean {
  if (!pick) return true
  const d = activityDate(c, createdAt)
  return !!d && d.getFullYear() === pick.year && d.getMonth() === pick.month
}

/** "Dec 2026" in the app's language (falls back to English month names if the platform can't format). */
export function monthLabel(pick: MonthPick, locale?: string): string {
  try {
    const s = new Date(pick.year, pick.month, 1).toLocaleDateString(locale, { month: 'short', year: 'numeric' })
    if (s && !/invalid/i.test(s)) return s
  } catch { /* fall through */ }
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][pick.month]} ${pick.year}`
}

/** Keys of the chats that "Mark all as read" should clear (unread or marked unread). */
export function unreadKeys(convs: readonly (Conv & { unread: number })[], marked: readonly string[]): string[] {
  return convs.filter((c) => c.unread > 0 || marked.includes(c.key)).map((c) => c.key)
}
