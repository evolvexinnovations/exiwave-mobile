/** 5 Dec (owner mockup, Reminders): All · Upcoming · Completed. Upcoming soonest first; Completed newest first. */
export type ReminderFilter = 'all' | 'upcoming' | 'completed'
type R = { id: string; dueAt: string; at?: string | null; state?: string }
const when = (r: R) => { const n = Date.parse(r.at || r.dueAt); return Number.isFinite(n) ? n : 0 }
export function remindersFor<T extends R>(f: ReminderFilter, upcoming: readonly T[], completed: readonly T[]): T[] {
  const up = [...upcoming].filter((r) => (r.state ?? 'SCHEDULED') === 'SCHEDULED').sort((a, b) => when(a) - when(b))
  const done = [...completed].filter((r) => r.state === 'FIRED').sort((a, b) => when(b) - when(a))
  return f === 'upcoming' ? up : f === 'completed' ? done : [...up, ...done]
}
