/**
 * 30 Dec (owner: "Month / Year only shows the current month and year — no way to browse previous years and months"):
 * the chat list's By-year / By-month views used to place each chat only under the month of its LAST message, so every
 * chat used recently landed in the current month and older months never appeared. Now a chat appears under every
 * month (and year) in which it has messages, ordered by its latest message in that month — so November, last year
 * and so on can be opened and show the chats from then. Pure (no React Native) so it can be tested directly.
 */
export type MonthGroup<C> = { month: number; count: number; convs: C[] }
export type YearGroup<C> = { year: number; monthsActive: number; count: number; convs: C[]; months: MonthGroup<C>[] }

/** times(c): every message time (ISO) of the chat on this phone; fallback(c): when it has none (e.g. a new group). */
export function buildActivityYears<C>(convs: C[], times: (c: C) => Iterable<string>, fallback: (c: C) => string | undefined): YearGroup<C>[] {
  // year → month → (chat → latest time in that month)
  const byYear = new Map<number, Map<number, Map<C, number>>>()
  const put = (c: C, ms: number) => {
    const d = new Date(ms)
    const y = d.getFullYear(), m = d.getMonth()
    let months = byYear.get(y)
    if (!months) { months = new Map(); byYear.set(y, months) }
    let chats = months.get(m)
    if (!chats) { chats = new Map(); months.set(m, chats) }
    const prev = chats.get(c)
    if (prev == null || ms > prev) chats.set(c, ms)
  }
  for (const c of convs) {
    let any = false
    for (const t of times(c)) {
      const ms = Date.parse(t)
      if (Number.isNaN(ms)) continue
      put(c, ms); any = true
    }
    if (!any) {
      const f = fallback(c)
      const ms = f ? Date.parse(f) : NaN
      if (!Number.isNaN(ms)) put(c, ms)
    }
  }
  return [...byYear.keys()].sort((a, b) => b - a).map((year) => {
    const monthsMap = byYear.get(year)!
    const latestInYear = new Map<C, number>()
    const months = [...monthsMap.keys()].sort((a, b) => b - a).map((month) => {
      const chats = monthsMap.get(month)!
      for (const [c, ms] of chats) if ((latestInYear.get(c) ?? -Infinity) < ms) latestInYear.set(c, ms)
      const ordered = [...chats.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c)
      return { month, count: ordered.length, convs: ordered }
    })
    // By-year: each chat once per year, by its latest message that year
    const convs = [...latestInYear.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c)
    return { year, monthsActive: months.length, count: convs.length, convs, months }
  })
}
