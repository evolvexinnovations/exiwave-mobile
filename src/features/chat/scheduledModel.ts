import type { ScheduledView, ScheduledStatus } from '../../modules/scheduled'

/** 3 Dec: rules for scheduled messages, shared by the sheet, the list and the reconcile loop. Same window as the server. */
export const SCHEDULE_MIN_MS = 60_000
export const SCHEDULE_MAX_MS = 30 * 24 * 3_600_000
/** A little slack so a picked time is still ahead when it reaches the server: the app asks for 2+ minutes. */
const SLACK_MS = 60_000

export function validScheduleTime(at: Date, now: number): boolean {
  const t = at.getTime()
  return !Number.isNaN(t) && t >= now + SCHEDULE_MIN_MS + SLACK_MS && t <= now + SCHEDULE_MAX_MS
}

/** Quick picks: in 1 hour, tonight 8 PM (only when it's 1h+ away), tomorrow 9 AM, Monday 9 AM (when tomorrow isn't Monday). */
export type SchedulePreset = '1h' | 'tonight' | 'tomorrow' | 'monday'
export function schedulePresets(now: Date): { key: SchedulePreset; at: Date }[] {
  const out: { key: SchedulePreset; at: Date }[] = [{ key: '1h', at: new Date(now.getTime() + 3_600_000) }]
  const tonight = new Date(now); tonight.setHours(20, 0, 0, 0)
  if (tonight.getTime() - now.getTime() >= 3_600_000) out.push({ key: 'tonight', at: tonight })
  const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(9, 0, 0, 0)
  out.push({ key: 'tomorrow', at: tomorrow })
  if (tomorrow.getDay() !== 1) {
    const monday = new Date(now); monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7)); monday.setHours(9, 0, 0, 0)
    out.push({ key: 'monday', at: monday })
  }
  return out
}

/** What this phone keeps for each scheduled message: the plaintext body (the server only has the sealed copy). */
export type LocalScheduled = { id: string; cid: string; key: string; body: Record<string, unknown> & { text?: string; sentAt: string }; sendAt: string; createdAt: string;
  /** Last status seen from the server (FAILED shows its reason). */ status?: ScheduledStatus; reason?: string | null;
  /** The phone tried to send a needs-phone message itself and it was refused: wait for the person (Send now / Delete). */ phoneTried?: boolean }

export type ReconcileAction =
  | { op: 'insertSent'; local: LocalScheduled; envelopeId: string; sentAt: string }
  | { op: 'sendFromPhone'; local: LocalScheduled }
  | { op: 'drop'; local: LocalScheduled }
  | { op: 'update'; local: LocalScheduled; patch: { sendAt: string; status: ScheduledStatus; reason: string | null } }

/**
 * Compare this phone's copies with the server's list. Sent → put it in the chat; needs-phone → send it here
 * (only the phone that scheduled it has the text); cancelled or gone from the server for a day → forget it.
 * FAILED stays so the person sees why and can send it now or delete it.
 */
export function reconcilePlan(local: LocalScheduled[], server: ScheduledView[], now: number): ReconcileAction[] {
  const byId = new Map(server.map((s) => [s.id, s]))
  const out: ReconcileAction[] = []
  for (const l of local) {
    const s = byId.get(l.id)
    if (!s) {
      if (now - Date.parse(l.createdAt) > 24 * 3_600_000) out.push({ op: 'drop', local: l })
      continue
    }
    if (s.status === 'SENT' && s.envelopeId) out.push({ op: 'insertSent', local: l, envelopeId: s.envelopeId, sentAt: s.sentAt ?? s.sendAt })
    else if (s.status === 'CANCELLED' || (s.status === 'SENT' && !s.envelopeId)) out.push({ op: 'drop', local: l })
    else if (s.status === 'NEEDS_PHONE' && !l.phoneTried) out.push({ op: 'sendFromPhone', local: l })
    else if (s.sendAt !== l.sendAt || s.status !== l.status || (s.failureReason ?? null) !== (l.reason ?? null))
      out.push({ op: 'update', local: l, patch: { sendAt: s.sendAt, status: s.status, reason: s.failureReason ?? null } })
  }
  return out
}

/** The chat's banner/list: this chat's messages still waiting (or failed), soonest first. */
export function scheduledFor(local: LocalScheduled[], key: string): LocalScheduled[] {
  return local.filter((l) => l.key === key).sort((a, b) => Date.parse(a.sendAt) - Date.parse(b.sendAt))
}
