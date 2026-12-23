import type { EventBody, MessageBody, RsvpResponse } from '../../core/crypto/envelope'

/**
 * Events in groups and communities (contract §4). Pure model: no React, no I/O, so the message store,
 * the bubble, notifications and the reminders all agree. The event rides inside the end-to-end
 * encrypted body (`kind: 'event'`); answers are 'rsvp' controls and changes are 'event-update'
 * controls from the creator. `rsvps` is folded in locally and never sent.
 */
export type { EventBody, RsvpResponse }

export const EVENT_TITLE_MAX = 100
export const EVENT_DESCRIPTION_MAX = 500
export const EVENT_LOCATION_MAX = 200
export const RSVP_RESPONSES: RsvpResponse[] = ['going', 'maybe', 'no']
const HOUR = 3_600_000

export function isRsvpResponse(v: unknown): v is RsvpResponse {
  return v === 'going' || v === 'maybe' || v === 'no'
}

function validIso(s: unknown): s is string {
  return typeof s === 'string' && !Number.isNaN(Date.parse(s))
}

/** Does this body carry a usable event? A malformed one falls back to plain rendering. */
export function isEventBody(body: MessageBody | null | undefined): body is MessageBody & { event: EventBody } {
  return !!body && body.kind === 'event' && !!body.event && typeof body.event.id === 'string' && typeof body.event.title === 'string' && validIso(body.event.startsAt)
}

/** One-line preview for the chat list / notifications / reply quotes. */
export function eventPreview(body: MessageBody | null | undefined): string | null {
  if (!isEventBody(body)) return null
  return `📅 ${body.event.canceled ? 'Canceled: ' : 'Event: '}${body.event.title}`
}

export type EventDraft = { title: string; description?: string; startsAt: Date | null; endsAt?: Date | null; location?: string; callLink?: string }
export type EventDraftError = 'title' | 'start' | 'past' | 'end'

/** Validate the composer form; returns the clean event or the first problem. `now` is ms epoch. */
export function validateEventDraft(id: string, d: EventDraft, now: number): { event: EventBody } | { error: EventDraftError } {
  const title = d.title.trim()
  if (!title) return { error: 'title' }
  if (!d.startsAt || Number.isNaN(d.startsAt.getTime())) return { error: 'start' }
  // A minute of grace so "now" from the picker still counts.
  if (d.startsAt.getTime() < now - 60_000) return { error: 'past' }
  if (d.endsAt && d.endsAt.getTime() <= d.startsAt.getTime()) return { error: 'end' }
  const description = d.description?.trim()
  const location = d.location?.trim()
  const callLink = d.callLink?.trim()
  return {
    event: {
      id,
      title: title.slice(0, EVENT_TITLE_MAX),
      startsAt: d.startsAt.toISOString(),
      ...(description ? { description: description.slice(0, EVENT_DESCRIPTION_MAX) } : {}),
      ...(d.endsAt ? { endsAt: d.endsAt.toISOString() } : {}),
      ...(location ? { location: location.slice(0, EVENT_LOCATION_MAX) } : {}),
      ...(callLink && /^https?:\/\//i.test(callLink) ? { callLink } : {})
    }
  }
}

/** Only the fields an 'event-update' may change, clamped like a new event. Unknown fields are dropped. */
export function sanitizePatch(patch: unknown): Partial<Omit<EventBody, 'id' | 'rsvps'>> {
  if (!patch || typeof patch !== 'object') return {}
  const p = patch as Record<string, unknown>
  const out: Partial<Omit<EventBody, 'id' | 'rsvps'>> = {}
  if (typeof p.title === 'string' && p.title.trim()) out.title = p.title.trim().slice(0, EVENT_TITLE_MAX)
  if (typeof p.description === 'string') out.description = p.description.trim().slice(0, EVENT_DESCRIPTION_MAX)
  if (validIso(p.startsAt)) out.startsAt = p.startsAt
  if (validIso(p.endsAt) || p.endsAt === '') out.endsAt = p.endsAt as string
  if (typeof p.location === 'string') out.location = p.location.trim().slice(0, EVENT_LOCATION_MAX)
  if (typeof p.callLink === 'string' && (p.callLink === '' || /^https?:\/\//i.test(p.callLink))) out.callLink = p.callLink
  if (typeof p.canceled === 'boolean') out.canceled = p.canceled
  return out
}

/** Apply a creator's change. Empty strings clear optional fields. Answers are kept. */
export function applyEventPatch(ev: EventBody, patch: unknown): EventBody {
  const p = sanitizePatch(patch)
  const next: EventBody = { ...ev, ...p }
  for (const k of ['description', 'endsAt', 'location', 'callLink'] as const) if (next[k] === '') delete next[k]
  if (next.endsAt && Date.parse(next.endsAt) <= Date.parse(next.startsAt)) delete next.endsAt
  return next
}

/** The latest answer per person wins. */
export function applyRsvp(ev: EventBody, userId: string, response: RsvpResponse): EventBody {
  if (!isRsvpResponse(response)) return ev
  return { ...ev, rsvps: { ...(ev.rsvps ?? {}), [userId]: response } }
}

export type RsvpSummary = { going: string[]; maybe: string[]; no: string[] }

/** Who answered what. The creator counts as going until they answer otherwise (as in WhatsApp). */
export function rsvpSummary(ev: EventBody, creatorId?: string): RsvpSummary {
  const out: RsvpSummary = { going: [], maybe: [], no: [] }
  const all = { ...(creatorId ? { [creatorId]: 'going' as RsvpResponse } : {}), ...(ev.rsvps ?? {}) }
  for (const [uid, r] of Object.entries(all)) if (isRsvpResponse(r)) out[r].push(uid)
  return out
}

export function myRsvp(ev: EventBody, myId: string | null, creatorId?: string): RsvpResponse | null {
  if (!myId) return null
  const r = ev.rsvps?.[myId]
  if (isRsvpResponse(r)) return r
  return creatorId && creatorId === myId ? 'going' : null
}

/** Has the event already finished? (Its end, or its start + 1 h when there's no end.) */
export function eventIsOver(ev: EventBody, now: number): boolean {
  const end = ev.endsAt ? Date.parse(ev.endsAt) : Date.parse(ev.startsAt) + HOUR
  return end < now
}

/**
 * Local reminders for someone going or maybe: 1 h before and at the start, only those still ahead.
 * None for a canceled event or for "can't go".
 */
export function eventReminderTimes(ev: EventBody, response: RsvpResponse | null, now: number): { kind: 'before' | 'start'; at: number }[] {
  if (ev.canceled || (response !== 'going' && response !== 'maybe')) return []
  const start = Date.parse(ev.startsAt)
  if (Number.isNaN(start)) return []
  return [{ kind: 'before' as const, at: start - HOUR }, { kind: 'start' as const, at: start }].filter((r) => r.at > now)
}

/** Strip the local aggregate before an event goes on the wire. */
export function wireEvent(ev: EventBody): EventBody {
  const { rsvps: _r, ...clean } = ev
  return clean
}
