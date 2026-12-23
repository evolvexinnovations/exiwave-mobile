/**
 * 11 Dec: helper for the old weekly Time rules schedule. 12 Dec (owner): Timer Rules are now a single start/end
 * period - see timerRuleModel.ts. Kept so nothing that still imports it breaks.
 */
export function windowAlreadyOver(days: number[], start: string, end: string, now: Date): boolean {
  const mins = (v: string) => { const [h, m] = v.split(':').map((x) => parseInt(x, 10)); return (h || 0) * 60 + (m || 0) }
  const today = now.getDay() === 0 ? 7 : now.getDay()
  if (!days.includes(today)) return false
  const s = mins(start), e = mins(end)
  if (e <= s) return false // overnight (or all day): still running into tomorrow
  return e <= now.getHours() * 60 + now.getMinutes()
}
