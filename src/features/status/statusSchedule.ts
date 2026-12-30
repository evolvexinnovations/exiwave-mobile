/**
 * 6 Dec (owner list: "scheduling a status"): the time the status being posted should go up (null = now). Set by the
 * composer around one post (or several, for a multi-pick) and read where the status is created. The server keeps it
 * hidden from everyone else until then and counts its 24 hours from then (at most 7 days ahead).
 */
let publishAt: string | null = null
export const MAX_SCHEDULE_DAYS = 7
export function setStatusPublishAt(at: Date | null): void { publishAt = at ? at.toISOString() : null }
export function statusPublishAt(): string | undefined { return publishAt ?? undefined }

/** A picked time is usable when it is at least a minute ahead and at most 7 days ahead. */
export function scheduleOk(at: Date, now: number): boolean {
  const t = at.getTime()
  return Number.isFinite(t) && t >= now + 60_000 && t <= now + MAX_SCHEDULE_DAYS * 86_400_000
}

/** Own statuses not yet up (their start is in the future) — shown as "Scheduled for …". */
export function isScheduled(createdAt: string, now: number): boolean {
  const t = Date.parse(createdAt)
  return Number.isFinite(t) && t > now + 5_000
}
