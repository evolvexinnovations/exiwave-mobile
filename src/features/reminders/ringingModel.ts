/**
 * Pure helpers for reminders that ring like a call (tester row 106, 16 Nov). No React Native here —
 * tested in test/r1116-exi.test.ts. The native side lives in modules/exi-calls/.../ReminderAlarm.kt.
 */

/** Native alarm id for an Exi reminder (server id) — stable, so re-scheduling replaces the old alarm. */
export const exiReminderAlarmId = (reminderId: string) => `exi:${reminderId}`

/** Where "Open in ExiWave" goes for an Exi reminder: the Reminders list, at that reminder. */
export function exiReminderLink(reminderId: string): string {
  return `exiwave://lists?tab=reminders&reminder=${encodeURIComponent(reminderId)}`
}

/** Where "Open in ExiWave" goes for a chat "Remind me": that chat, at that message. Key = "direct:<id>" | "group:<id>". */
export function messageReminderLink(key: string, messageId: string): string | null {
  const i = key.indexOf(':')
  if (i <= 0) return null
  const kind = key.slice(0, i) === 'group' ? 'group' : 'direct'
  const id = key.slice(i + 1)
  if (!id) return null
  return `exiwave://chat/${encodeURIComponent(id)}?kind=${kind}&msg=${encodeURIComponent(messageId)}`
}

/** Should this reminder ring at all from the phone? Only scheduled ones that are still in the future. */
export function shouldRing(r: { state: string; at?: string | null; dueAt: string }, now: number): Date | null {
  if (r.state !== 'SCHEDULED') return null
  const d = new Date(r.at || r.dueAt)
  if (isNaN(d.getTime()) || d.getTime() <= now + 1000) return null
  return d
}

/** Native schedule result → was the alarm set exactly, only approximately, or not at all. */
export type RingSchedule = 'exact' | 'inexact' | 'failed'
export function parseScheduleResult(v: unknown): RingSchedule {
  return v === 'exact' || v === 'inexact' ? v : 'failed'
}
