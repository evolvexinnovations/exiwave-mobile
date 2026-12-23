import { currentLocale, tNow } from '../core/i18n'

/**
 * Chat-style timestamps. Every formatter uses the app language's locale (en-IN / te-IN / ta-IN /
 * hi-IN), so weekday and month names follow the language the user picked, not the phone's locale.
 * Callers that live in components re-render on language change because the screens use `useT()`.
 */
function fmt(d: Date, opts: Intl.DateTimeFormatOptions): string {
  try { return d.toLocaleString(currentLocale(), opts) } catch { return d.toLocaleString(undefined, opts) }
}

/** Short, chat-style relative timestamps. */
export function shortTime(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const yesterday = new Date(now.getTime() - 86400000).toDateString() === d.toDateString()
  if (sameDay) return fmt(d, { hour: 'numeric', minute: '2-digit' })
  if (yesterday) return tNow('time.yesterday')
  const days = Math.floor((now.getTime() - d.getTime()) / 86400000)
  if (days < 7) return fmt(d, { weekday: 'short' })
  return fmt(d, { day: 'numeric', month: 'short' })
}

export function clockTime(iso?: string | null): string {
  if (!iso) return ''
  return fmt(new Date(iso), { hour: 'numeric', minute: '2-digit' })
}

/** A plain calendar date like "12 Nov 2026" for media/file lists. */
export function shortDate(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return fmt(d, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Weekday + day/month + time, e.g. reminders and circle events. */
export function dateTimeLabel(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return fmt(d, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

/** Date only, locale default order (used for "deleted after {date}"). */
export function longDate(iso?: string | Date | null): string {
  if (!iso) return ''
  const d = iso instanceof Date ? iso : new Date(iso)
  if (isNaN(d.getTime())) return ''
  return fmt(d, { day: 'numeric', month: 'long', year: 'numeric' })
}
