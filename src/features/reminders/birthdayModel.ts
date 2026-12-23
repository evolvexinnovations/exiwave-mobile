/**
 * Birthday / important-date banner on the Chats home screen (tester row 42, 23 Nov). Pure: no React
 * Native, tested in test/r1123-misc.test.ts.
 *
 * From 00:00 to 23:59 (phone's local time) on the day of a saved date, the home screen shows
 * "Today Neetha is celebrating her birthday." under the greeting. It is driven by the saved dates
 * themselves, not by the notification, so dismissing the notification doesn't hide it.
 */

export interface DateLike { id: string; label: string; relation?: string | null; month: number; day: number; year?: number | null }

export type BannerLine =
  | { id: string; kind: 'birthday'; name: string; pronoun: 'her' | 'his' | 'their' }
  | { id: string; kind: 'other'; label: string }

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** Is this saved date "today" on the phone? 29 Feb dates show on 28 Feb in other years. */
export function isToday(d: { month: number; day: number }, now: Date): boolean {
  const m = now.getMonth() + 1, day = now.getDate()
  if (d.month === m && d.day === day) return true
  return d.month === 2 && d.day === 29 && m === 2 && day === 28 && !isLeap(now.getFullYear())
}

const BIRTHDAY = /\b(birthday|b'?day|bday)\b|పుట్టినరోజు|పుట్టిన రోజు|பிறந்தநாள்|பிறந்த நாள்|जन्मदिन|जन्म दिन/i
const FEMALE = /\b(mother|mom|mum|amma|sister|wife|daughter|aunt|aunty|grandmother|grandma|girlfriend|niece|akka|chelli|didi|maa|mummy|bhabhi|she|her)\b/i
const MALE = /\b(father|dad|daddy|nanna|appa|brother|husband|son|uncle|grandfather|grandpa|boyfriend|nephew|anna|thammudu|bhaiya|papa|he|him|his)\b/i

/**
 * The person's name from a label like "Neetha's birthday", "Neetha birthday", "Birthday of Neetha",
 * "Birthday - Neetha". Falls back to the whole label without the word "birthday".
 */
export function nameFromLabel(label: string): string {
  // "Happy birthday Neetha" → "Neetha" (26 Nov: it gave "Happy").
  const s = label.trim().replace(/\s+/g, ' ').replace(/^(?:happy|many happy returns(?: of the day)?)[\s,!]+(?=(?:birthday|b'?day|bday)\b)/i, '')
  let m = /^(.+?)(?:'s|’s|s'|’)?\s*(?:birthday|b'?day|bday)\b/i.exec(s)
  if (m && m[1].trim()) return tidy(m[1])
  m = /^(?:birthday|b'?day|bday)[\s,!]+(?!of\b|for\b)([^\s-:–—].*)$/i.exec(s)
  if (m && m[1].trim()) return tidy(m[1])
  m = /\b(?:birthday|b'?day|bday)\s*(?:of|for|[-:–—])\s*(.+)$/i.exec(s)
  if (m && m[1].trim()) return tidy(m[1])
  const stripped = tidy(s.replace(BIRTHDAY, ' '))
  return stripped || s
}

function tidy(v: string): string {
  return v.replace(/[🎂🎉🎈🥳]/gu, '').replace(/^(?:my|our)\s+/i, '').replace(/['’]s$/i, '').replace(/[\s,.:;!?–—-]+$/g, '').replace(/^[\s,.:;–—-]+/g, '').trim()
}

/** her / his from the relation ("sister", "father") or label words; otherwise a neutral "their". */
export function pronounFor(d: { label: string; relation?: string | null }): 'her' | 'his' | 'their' {
  const words = `${d.relation ?? ''} ${d.label}`
  const f = FEMALE.test(words), m = MALE.test(words)
  if (f && !m) return 'her'
  if (m && !f) return 'his'
  return 'their'
}

export function isBirthday(d: { label: string }): boolean { return BIRTHDAY.test(d.label) }

/** Banner lines for today, birthdays first, in the order they were saved. */
export function bannerLines(dates: DateLike[] | null | undefined, now: Date): BannerLine[] {
  const today = (dates ?? []).filter((d) => d && typeof d.month === 'number' && typeof d.day === 'number' && isToday(d, now))
  const bdays: BannerLine[] = [], others: BannerLine[] = []
  for (const d of today) {
    // A label that is only "Birthday" names nobody: show it as a plain date line instead (26 Nov).
    const name = isBirthday(d) ? nameFromLabel(d.label) : ''
    if (name && !BIRTHDAY.test(name)) bdays.push({ id: d.id, kind: 'birthday', name, pronoun: pronounFor(d) })
    else others.push({ id: d.id, kind: 'other', label: d.label.trim() })
  }
  return [...bdays, ...others]
}

/** Milliseconds until the next local midnight (+1 s so the date has surely changed). */
export function msUntilNextMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0)
  return Math.max(1000, next.getTime() - now.getTime())
}

/** Local day key ("2026-11-17") — the banner re-renders when it changes. */
export function dayKey(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** Fill {name} / {label} / {n} in a translated template. */
export function fill(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all))
}
