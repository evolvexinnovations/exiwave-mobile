import type { MessageBody } from '../../core/crypto/envelope'
import { eventPreview } from './events'

/**
 * Pure helpers for the rich attachment kinds (location / contact / poll). No React, no I/O, so the
 * message store, notifier, chat list and bubbles all agree on previews, URLs and vote tallies.
 */

export type RichKind = NonNullable<MessageBody['kind']>
export type LocationPayload = NonNullable<MessageBody['location']>
export type ContactPayload = NonNullable<MessageBody['contact']>
export type PollPayload = NonNullable<MessageBody['poll']>

export const POLL_MIN_OPTIONS = 2
export const POLL_MAX_OPTIONS = 8
export const POLL_QUESTION_MAX = 200
export const POLL_OPTION_MAX = 80

/** Which rich kind a body carries, validated so a malformed body falls back to plain rendering. */
export function richKindOf(body: MessageBody | undefined | null): RichKind | null {
  if (!body) return null
  if (body.kind === 'location' && body.location && isFinite(body.location.lat) && isFinite(body.location.lng)) return 'location'
  if (body.kind === 'contact' && body.contact && typeof body.contact.name === 'string' && Array.isArray(body.contact.phones)) return 'contact'
  if (body.kind === 'poll' && body.poll && typeof body.poll.question === 'string' && Array.isArray(body.poll.options) && body.poll.options.length >= POLL_MIN_OPTIONS) return 'poll'
  return null
}

/**
 * One-line, language-neutral summary used for notifications, the chat-list row, reply quotes and
 * forwards: "📍 Location", "👤 Contact: Name", "📊 Poll: question". Returns null for other bodies.
 */
export function richPreview(body: MessageBody | undefined | null): string | null {
  const ev = eventPreview(body)
  if (ev) return ev
  const kind = richKindOf(body)
  if (!kind || !body) return null
  if (kind === 'location') return body.location!.label ? `📍 Location · ${body.location!.label}` : '📍 Location'
  if (kind === 'contact') return `👤 Contact: ${body.contact!.name || body.contact!.phones[0] || ''}`.trim()
  return `📊 Poll: ${body.poll!.question}`
}

// ---------------------------------------------------------------- location

function round(n: number, places = 6): number {
  const f = 10 ** places
  return Math.round(n * f) / f
}

/** OpenStreetMap embed (no API key). `span` is the half-width of the bbox in degrees. */
export function osmEmbedUrl(lat: number, lng: number, span = 0.004): string {
  const bbox = [round(lng - span), round(lat - span), round(lng + span), round(lat + span)].join('%2C')
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${round(lat)}%2C${round(lng)}`
}

/** Native maps deep link (Android `geo:`), with an https fallback every platform can open. */
export function mapsLinks(lat: number, lng: number, label?: string): { geo: string; web: string } {
  const q = `${round(lat)},${round(lng)}`
  const geo = label ? `geo:${q}?q=${q}(${encodeURIComponent(label)})` : `geo:${q}?q=${q}`
  const web = `https://maps.google.com/?q=${q}`
  return { geo, web }
}

/** Compact "±12 m" style accuracy text. */
export function accuracyText(accuracy?: number): string | null {
  if (accuracy == null || !isFinite(accuracy) || accuracy <= 0) return null
  return accuracy >= 1000 ? `±${(accuracy / 1000).toFixed(1)} km` : `±${Math.round(accuracy)} m`
}

// ---------------------------------------------------------------- contact

export function contactInitial(name: string, fallback = '?'): string {
  const s = name.trim()
  return s ? s[0].toUpperCase() : fallback
}

// ---------------------------------------------------------------- poll

export type PollTally = {
  /** Vote count per option index. */
  counts: number[]
  /** Voter userIds per option index, in arrival order. */
  voters: string[][]
  /** Number of distinct people who voted (not the sum of counts — multi-answer polls). */
  totalVoters: number
}

/** Fold `votes` (userId -> option indexes) into per-option counts; ignores out-of-range indexes. */
export function tallyPoll(poll: PollPayload): PollTally {
  const n = poll.options.length
  const counts = new Array<number>(n).fill(0)
  const voters: string[][] = Array.from({ length: n }, () => [])
  let totalVoters = 0
  for (const [uid, choices] of Object.entries(poll.votes ?? {})) {
    const valid = uniqueChoices(choices, n, poll.multi)
    if (valid.length === 0) continue
    totalVoters++
    for (const i of valid) { counts[i]++; voters[i].push(uid) }
  }
  return { counts, voters, totalVoters }
}

/** Sanitise a choice set: integers within range, de-duplicated, and at most one for single-answer polls. */
export function uniqueChoices(choices: number[] | undefined, optionCount: number, multi: boolean): number[] {
  if (!Array.isArray(choices)) return []
  const out: number[] = []
  for (const c of choices) {
    if (!Number.isInteger(c) || c < 0 || c >= optionCount || out.includes(c)) continue
    out.push(c)
  }
  return multi ? out.sort((a, b) => a - b) : out.slice(0, 1)
}

/** The next choice set after tapping `index`: toggle for multi, switch (or retract on re-tap) for single. */
export function nextChoices(current: number[], index: number, multi: boolean): number[] {
  if (multi) return current.includes(index) ? current.filter((i) => i !== index) : [...current, index].sort((a, b) => a - b)
  return current.includes(index) ? [] : [index]
}

export type PollDraftError = 'question' | 'options' | 'duplicate' | null

/** Validate a composer draft; returns the trimmed poll or the first problem found. */
export function validatePollDraft(question: string, options: string[], multi: boolean, anonymous: boolean): { poll: PollPayload } | { error: PollDraftError } {
  const q = question.trim()
  if (!q) return { error: 'question' }
  const opts = options.map((o) => o.trim()).filter(Boolean)
  if (opts.length < POLL_MIN_OPTIONS || opts.length > POLL_MAX_OPTIONS) return { error: 'options' }
  if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) return { error: 'duplicate' }
  return { poll: { question: q.slice(0, POLL_QUESTION_MAX), options: opts.map((o) => o.slice(0, POLL_OPTION_MAX)), multi, ...(anonymous ? { anonymous: true } : {}) } }
}
