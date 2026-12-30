/**
 * 12 Dec (owner): Timer Rules are one period - a start and an end date + time - during which one-to-one messages (or
 * calls) to you are held off. Groups are never affected. Pure functions, unit-tested; the server checks the same rules
 * against its own clock, so a phone with a wrong clock or timezone can't save a rule in the past.
 */
export type TimerStatus = 'SCHEDULED' | 'ACTIVE' | 'EXPIRED'
export type TimerError = 'missingStart' | 'missingEnd' | 'startPast' | 'endPast' | 'endBeforeStart' | 'tooLong' | 'tooFar'

const MIN = 60_000
const DAY = 24 * 60 * MIN
/** A start this close behind "now" counts as now (the minute just rolled over while you were picking). */
export const START_GRACE_MS = MIN
export const MAX_LENGTH_MS = 90 * DAY
export const MAX_AHEAD_MS = 365 * DAY

/** Why this period can't be saved, or null when it can. */
export function validateTimerRule(start: Date | null, end: Date | null, now: number): TimerError | null {
  if (!start || Number.isNaN(start.getTime())) return 'missingStart'
  if (!end || Number.isNaN(end.getTime())) return 'missingEnd'
  const s = start.getTime(), e = end.getTime()
  if (s < now - START_GRACE_MS) return 'startPast'
  if (e <= now) return 'endPast'
  if (e <= s) return 'endBeforeStart'
  if (s > now + MAX_AHEAD_MS) return 'tooFar'
  if (e - Math.max(s, now) > MAX_LENGTH_MS) return 'tooLong'
  return null
}

/** Status of a period at a moment (the same rule the server uses: [start, end)). */
export function statusAt(startsAt: string, endsAt: string, now: number): TimerStatus {
  const s = Date.parse(startsAt), e = Date.parse(endsAt)
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 'EXPIRED' // unreadable: never shown as restricting
  return now < s ? 'SCHEDULED' : now < e ? 'ACTIVE' : 'EXPIRED'
}

/**
 * How far the phone's clock is from the server's (ms to add to Date.now()). Measured from the policy response, so
 * statuses flip at the real start / end even if the phone's clock or timezone is wrong. Ignored when unreadable.
 */
export function clockOffset(serverTime: string | undefined, localNow: number): number {
  const s = serverTime ? Date.parse(serverTime) : NaN
  if (!Number.isFinite(s)) return 0
  const off = s - localNow
  return Math.abs(off) < 5000 ? 0 : off // within a few seconds: network delay, not a wrong clock
}

/** Milliseconds until the next status change of these periods (start or end), or null if none is coming. */
export function msUntilNextChange(rules: { startsAt: string; endsAt: string }[], now: number): number | null {
  let best: number | null = null
  for (const r of rules) {
    for (const t of [Date.parse(r.startsAt), Date.parse(r.endsAt)]) {
      if (Number.isFinite(t) && t > now && (best === null || t - now < best)) best = t - now
    }
  }
  return best
}

/** Default period for a new rule: from the next 5-minute mark for one hour. */
export function defaultPeriod(now: number): { start: Date; end: Date } {
  const start = new Date(Math.ceil((now + MIN) / (5 * MIN)) * 5 * MIN)
  return { start, end: new Date(start.getTime() + 60 * MIN) }
}

/** A date with the time of day of another (local time). */
export function withTime(day: Date, time: Date): Date {
  const d = new Date(day)
  d.setHours(time.getHours(), time.getMinutes(), 0, 0)
  return d
}
/** A time of day with the calendar date of another (local time). */
export function withDate(time: Date, day: Date): Date {
  const d = new Date(time)
  d.setFullYear(day.getFullYear(), day.getMonth(), day.getDate())
  d.setSeconds(0, 0)
  return d
}

/** Start of today (local) - the earliest day the date picker offers. */
export function startOfDay(now: number): Date {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d
}

/**
 * Picking a date can push the time into the past (today chosen while the time says 9 am at 4 pm): move it to the
 * next 5-minute mark instead of leaving an invalid value. Keeps the end at least as long after the start as before.
 */
export function afterStartPicked(start: Date, end: Date, prevStart: Date, now: number): { start: Date; end: Date } {
  let s = start
  if (s.getTime() < now - START_GRACE_MS) s = defaultPeriod(now).start
  const length = Math.max(15 * MIN, end.getTime() - prevStart.getTime())
  const e = end.getTime() <= s.getTime() ? new Date(s.getTime() + length) : end
  return { start: s, end: e }
}

/** "45 min", "2 h 30 min", "3 d 4 h" - compact, the same in every language. */
export function formatDuration(ms: number): string {
  const m = Math.max(0, Math.round(ms / MIN))
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60
  if (d > 0) return h ? `${d} d ${h} h` : `${d} d`
  if (h > 0) return mm ? `${h} h ${mm} min` : `${h} h`
  return `${mm} min`
}

/** One word for the Privacy list: ACTIVE if any rule is in force, else SCHEDULED if one is coming, else OFF. */
export function timerSummary(rules: { startsAt: string; endsAt: string }[], now: number): 'ACTIVE' | 'SCHEDULED' | 'OFF' {
  const st = rules.map((r) => statusAt(r.startsAt, r.endsAt, now))
  return st.includes('ACTIVE') ? 'ACTIVE' : st.includes('SCHEDULED') ? 'SCHEDULED' : 'OFF'
}
