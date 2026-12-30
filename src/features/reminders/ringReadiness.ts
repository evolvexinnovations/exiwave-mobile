/**
 * Can a reminder made through Hey Exi / Exi really ring like a call (tester row 41, 23 Nov)? Pure, tested
 * in test/r1123-misc.test.ts. The phone-side checks live in ringPermissions.ts.
 *
 * The native alarm (ReminderAlarm.kt) needs, on Android:
 *  - the ringing code in this build (older APKs only get the server's plain notification),
 *  - notifications allowed (Android 13+: without it the full-screen alert can't show at all),
 *  - exact alarms ("Alarms & reminders", Android 12+): otherwise it may ring minutes late AND Android
 *    refuses to start the ringing service from an inexact alarm, so it would only ring briefly,
 *  - full-screen intents (Android 14+): otherwise only a heads-up notification shows, not the alert.
 */
export interface RingFacts { android: boolean; available: boolean; notifications: boolean; exact: boolean; fullScreen: boolean }

export type RingIssue = 'old' | 'notifications' | 'exact' | 'fullScreen'

/** The first thing to fix, in the order that matters most; null when the reminder will ring properly. */
export function ringIssue(f: RingFacts): RingIssue | null {
  if (!f.android) return null
  if (!f.available) return 'old'
  if (!f.notifications) return 'notifications'
  if (!f.exact) return 'exact'
  if (!f.fullScreen) return 'fullScreen'
  return null
}

/**
 * Should Exi's setup panel still ask for "Allow exact alarms"? (phone, 1 Dec: it said "On — one more step"
 * on every Android 12+ phone, even with "Alarms & reminders" already allowed.) Builds with the native
 * alarm can read the real permission; older builds can't, so they keep asking until it was opened once.
 */
export function exactAlarmStepNeeded(sdk: number, nativeAvailable: boolean, canExact: boolean, askedBefore: boolean): boolean {
  if (sdk < 31) return false
  if (nativeAvailable) return !canExact
  return !askedBefore
}

/** Is this Exi result one that just created or changed a scheduled reminder? Returns its record(s). */
export function remindersIn(result: { status?: string | null; action?: string | null; actions?: { tool: string; ok: boolean; record?: unknown }[] | null; data?: Record<string, unknown> | null } | null | undefined): ReminderLike[] {
  if (!result) return []
  const out: ReminderLike[] = []
  const actions = Array.isArray(result.actions) ? result.actions : []
  for (const a of actions) {
    if (!a || !a.ok || (a.tool !== 'create_reminder' && a.tool !== 'update_reminder')) continue
    const r = a.record as ReminderLike | null | undefined
    if (r && typeof r.id === 'string' && r.state === 'SCHEDULED') out.push(r)
  }
  // Older servers: reminder.create with only data.reminderId / dueAt.
  const d = result.data ?? {}
  if (actions.length === 0 && result.status === 'DONE' && result.action === 'reminder.create' && typeof d.reminderId === 'string' && typeof d.dueAt === 'string') {
    out.push({ id: d.reminderId, label: String(d.label ?? ''), dueAt: d.dueAt, at: null, state: 'SCHEDULED', kind: 'REMINDER' })
  }
  return out
}

export interface ReminderLike { id: string; label: string; dueAt: string; at?: string | null; state: string; kind?: string }
