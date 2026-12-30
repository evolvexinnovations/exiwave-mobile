// Pure group / community logic (no React Native imports) so it can be unit-tested under node.

// ---------------------------------------------------------------- mute durations (WhatsApp: 8 hours · 1 week · Always)

export type MuteOptionId = '8h' | '1w' | 'always'
export const MUTE_OPTIONS: readonly { id: MuteOptionId; hours: number | 'always' }[] = [
  { id: '8h', hours: 8 },
  { id: '1w', hours: 24 * 7 },
  { id: 'always', hours: 'always' }
]
/** WhatsApp pre-selects the shortest duration. */
export const DEFAULT_MUTE_OPTION: MuteOptionId = '8h'

/** The `hours` argument chatPrefs.mute() takes for an option. */
export function muteHours(id: MuteOptionId): number | 'always' {
  return MUTE_OPTIONS.find((o) => o.id === id)?.hours ?? 8
}

/** The stored `mutedUntil` value (epoch ms; -1 = always) for an option chosen at `now`. Same encoding as the server. */
export function mutedUntilFor(id: MuteOptionId, now: number): number {
  const h = muteHours(id)
  return h === 'always' ? -1 : now + h * 3_600_000
}

/** Is a stored `mutedUntil` value still muting at `now`? (-1 = always; anything in the past = not muted.) */
export function isMutedValue(until: number | null | undefined, now: number): boolean {
  if (until === undefined || until === null || until === 0) return false
  return until === -1 || until > now
}

// ---------------------------------------------------------------- pushes for muted chats

export type PushData = { type?: string; conversationType?: string; groupId?: string; senderId?: string }

/** The chat a message push belongs to ("group:<id>" / "direct:<senderId>"), or null for any other push. */
export function pushConversationKey(d: PushData | null | undefined): string | null {
  if (!d || d.type !== 'message.new') return null
  if (d.conversationType === 'GROUP' || d.groupId) return d.groupId ? `group:${d.groupId.toLowerCase()}` : null
  return d.senderId ? `direct:${d.senderId.toLowerCase()}` : null
}

/** A message push for a chat the user muted must not show a banner or play a sound. */
export function shouldSilencePush(d: PushData | null | undefined, mutedUntil: Record<string, number>, now: number): boolean {
  const key = pushConversationKey(d)
  return !!key && isMutedValue(mutedUntil[key], now)
}

// ---------------------------------------------------------------- communities

export type CommunityRef = { id: string; name: string; announcementGroupId?: string | null }

/**
 * The community whose announcement group this is, or null for an ordinary group. The server refuses to let a
 * member leave an announcement group on its own ("Leave the community to stop getting its announcements"),
 * so "Exit" on such a chat must leave the community instead.
 */
export function communityOfGroup<T extends CommunityRef>(communities: readonly T[] | null | undefined, groupId: string): T | null {
  if (!communities || !groupId) return null
  const g = groupId.toLowerCase()
  return communities.find((c) => !!c.announcementGroupId && c.announcementGroupId.toLowerCase() === g) ?? null
}

/** The server's refusal text for leaving a community-managed group (matches GroupService.leave). */
export function isCommunityManagedRefusal(message: string | null | undefined): boolean {
  return !!message && /leave the community/i.test(message)
}

// ---------------------------------------------------------------- membership system lines ("Ravi added Sita")

export type GroupEventPayload = { groupId: string; event: string; actorId: string | null; subjectId: string | null; detail?: Record<string, string> }
/** 'changed' (5 Dec): the group's name, description, photo or "who can send" changed — the change is in `change`. */
export type MembershipKind = 'joined' | 'removed' | 'left' | 'changed'
export type GroupChange =
  | { field: 'name'; value: string }
  | { field: 'description'; removed: boolean }
  | { field: 'photo'; removed: boolean }
  | { field: 'onlyAdminsPost' | 'onlyAdminsInvite'; on: boolean }
export type MembershipEntry = {
  id: string            // the server envelope id (dedupe key)
  groupId: string
  kind: MembershipKind
  actorId: string | null
  subjectId: string | null
  at: string            // ISO time the server created the event
  change?: GroupChange  // for kind 'changed'
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Base64 → UTF-8 string (system envelopes are base64 of the server's JSON payload). */
export function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '')
  const bytes: number[] = []
  for (let i = 0; i < clean.length; i += 4) {
    const c = [0, 1, 2, 3].map((k) => (i + k < clean.length ? B64.indexOf(clean[i + k]) : -1))
    const n = (c[0] << 18) | (c[1] << 12) | ((c[2] < 0 ? 0 : c[2]) << 6) | (c[3] < 0 ? 0 : c[3])
    bytes.push((n >> 16) & 255)
    if (c[2] >= 0) bytes.push((n >> 8) & 255)
    if (c[3] >= 0) bytes.push(n & 255)
  }
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (b < 0x80) out += String.fromCharCode(b)
    else if (b >= 0xc0 && b < 0xe0) out += String.fromCharCode(((b & 31) << 6) | (bytes[++i] & 63))
    else if (b >= 0xe0 && b < 0xf0) out += String.fromCharCode(((b & 15) << 12) | ((bytes[++i] & 63) << 6) | (bytes[++i] & 63))
    else { const cp = ((b & 7) << 18) | ((bytes[++i] & 63) << 12) | ((bytes[++i] & 63) << 6) | (bytes[++i] & 63); out += String.fromCodePoint(cp) }
  }
  return out
}

/**
 * The payload of a "group-event" system envelope: base64 JSON {groupId, event, actorId, subjectId}
 * (com.exiwave.messaging.GroupEventRelay). NB the envelope itself has NO groupId — it's only in the payload.
 */
export function parseGroupEvent(ciphertext: string | null | undefined): GroupEventPayload | null {
  if (!ciphertext) return null
  let raw: unknown
  try { raw = JSON.parse(decodeBase64Utf8(ciphertext)) } catch { return null }
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.groupId !== 'string' || typeof o.event !== 'string') return null
  const str = (v: unknown) => (typeof v === 'string' && v ? v.toLowerCase() : null)
  const detail: Record<string, string> = {}
  if (o.detail && typeof o.detail === 'object') for (const [k, v] of Object.entries(o.detail as Record<string, unknown>)) if (typeof v === 'string' && k.length <= 40) detail[k] = v.slice(0, 120)
  return { groupId: o.groupId.toLowerCase(), event: o.event, actorId: str(o.actorId), subjectId: str(o.subjectId), ...(Object.keys(detail).length ? { detail } : {}) }
}

/** 5 Dec: what a "group.updated" event changed (null = nothing to show; older servers send no detail). */
export function groupChangeOf(detail: Record<string, string> | undefined): GroupChange | null {
  if (!detail) return null
  if (typeof detail.name === 'string' && detail.name.trim()) return { field: 'name', value: detail.name.trim() }
  if (detail.description === '1' || detail.description === '0') return { field: 'description', removed: detail.description === '0' }
  if (detail.photo === 'set' || detail.photo === 'removed') return { field: 'photo', removed: detail.photo === 'removed' }
  if (detail.onlyAdminsPost === 'true' || detail.onlyAdminsPost === 'false') return { field: 'onlyAdminsPost', on: detail.onlyAdminsPost === 'true' }
  if (detail.onlyAdminsInvite === 'true' || detail.onlyAdminsInvite === 'false') return { field: 'onlyAdminsInvite', on: detail.onlyAdminsInvite === 'true' }
  return null
}

/** Which membership line an event becomes (null = not a membership change: settings, role, join request…). */
export function membershipKind(event: string): MembershipKind | null {
  switch (event) {
    case 'group.member-joined': return 'joined'
    case 'group.member-removed': return 'removed'
    case 'group.member-left': return 'left'
    case 'group.updated': return 'changed'
    default: return null
  }
}

export function toMembershipEntry(envelopeId: string, at: string, p: GroupEventPayload | null): MembershipEntry | null {
  if (!p || !envelopeId) return null
  const kind = membershipKind(p.event)
  if (!kind) return null
  if (kind === 'changed') {
    const change = groupChangeOf(p.detail)
    return change ? { id: envelopeId, groupId: p.groupId, kind, actorId: p.actorId, subjectId: p.subjectId, at, change } : null
  }
  return { id: envelopeId, groupId: p.groupId, kind, actorId: p.actorId, subjectId: p.subjectId, at }
}

export type MembershipTextKey =
  | 'qgroup.ev.added' | 'qgroup.ev.youAdded' | 'qgroup.ev.addedYou'
  | 'qgroup.ev.joined' | 'qgroup.ev.youJoined'
  | 'qgroup.ev.removed' | 'qgroup.ev.youRemoved' | 'qgroup.ev.removedYou' | 'qgroup.ev.wasRemoved'
  | 'qgroup.ev.left' | 'qgroup.ev.youLeft'

/** The WhatsApp wording for a line, from the viewer's point of view. Names are filled in by the caller. */
export function membershipText(e: Pick<MembershipEntry, 'kind' | 'actorId' | 'subjectId'>, myId: string | null): { key: MembershipTextKey; actor: string | null; subject: string | null } {
  const me = myId?.toLowerCase() ?? null
  const actor = e.actorId, subject = e.subjectId ?? e.actorId
  const self = !!actor && actor === subject
  const iAmActor = !!me && actor === me, iAmSubject = !!me && subject === me
  const r = (key: MembershipTextKey) => ({ key, actor, subject })
  switch (e.kind) {
    case 'joined':
      if (self || !actor) return r(iAmSubject ? 'qgroup.ev.youJoined' : 'qgroup.ev.joined')
      if (iAmActor) return r('qgroup.ev.youAdded')
      if (iAmSubject) return r('qgroup.ev.addedYou')
      return r('qgroup.ev.added')
    case 'removed':
      if (!actor) return r('qgroup.ev.wasRemoved')
      if (iAmActor) return r('qgroup.ev.youRemoved')
      if (iAmSubject) return r('qgroup.ev.removedYou')
      return r('qgroup.ev.removed')
    case 'left':
      // A community removal mirrors into the announcement group as "member-left" with a different actor.
      if (!self && actor) return r(iAmActor ? 'qgroup.ev.youRemoved' : iAmSubject ? 'qgroup.ev.removedYou' : 'qgroup.ev.removed')
      return r(iAmSubject ? 'qgroup.ev.youLeft' : 'qgroup.ev.left')
    case 'changed':
      // Shown with changeText (r1205 strings); this key is only a fallback.
      return r('qgroup.ev.joined')
  }
}

export type ChangeTextKey = 'r5.gev.name' | 'r5.gev.youName' | 'r5.gev.desc' | 'r5.gev.youDesc' | 'r5.gev.descRemoved' | 'r5.gev.youDescRemoved'
  | 'r5.gev.photo' | 'r5.gev.youPhoto' | 'r5.gev.photoRemoved' | 'r5.gev.youPhotoRemoved'
  | 'r5.gev.adminsSend' | 'r5.gev.youAdminsSend' | 'r5.gev.allSend' | 'r5.gev.youAllSend'
  | 'r5.gev.adminsAdd' | 'r5.gev.youAdminsAdd' | 'r5.gev.allAdd' | 'r5.gev.youAllAdd'

/** 5 Dec: "Bala changed the group name to “Frnds”" / "You changed this group's photo"… from the viewer's point of view. */
export function changeText(change: GroupChange, actorId: string | null, myId: string | null): { key: ChangeTextKey; value: string } {
  const me = !!myId && !!actorId && actorId === myId.toLowerCase()
  const k = (them: ChangeTextKey, you: ChangeTextKey) => (me ? you : them)
  switch (change.field) {
    case 'name': return { key: k('r5.gev.name', 'r5.gev.youName'), value: change.value }
    case 'description': return { key: change.removed ? k('r5.gev.descRemoved', 'r5.gev.youDescRemoved') : k('r5.gev.desc', 'r5.gev.youDesc'), value: '' }
    case 'photo': return { key: change.removed ? k('r5.gev.photoRemoved', 'r5.gev.youPhotoRemoved') : k('r5.gev.photo', 'r5.gev.youPhoto'), value: '' }
    case 'onlyAdminsPost': return { key: change.on ? k('r5.gev.adminsSend', 'r5.gev.youAdminsSend') : k('r5.gev.allSend', 'r5.gev.youAllSend'), value: '' }
    case 'onlyAdminsInvite': return { key: change.on ? k('r5.gev.adminsAdd', 'r5.gev.youAdminsAdd') : k('r5.gev.allAdd', 'r5.gev.youAllAdd'), value: '' }
  }
}

/** Add entries (dedupe by id, oldest first, keep the newest `cap`). */
export function addEntries(existing: readonly MembershipEntry[], incoming: readonly MembershipEntry[], cap = 200): MembershipEntry[] {
  const seen = new Set(existing.map((e) => e.id))
  const all = [...existing]
  for (const e of incoming) if (!seen.has(e.id)) { seen.add(e.id); all.push(e) }
  all.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  return all.length > cap ? all.slice(all.length - cap) : all
}

/** Merge chat messages and membership lines into one list ordered by time (oldest first), for the chat screen. */
export function mergeByTime<M extends { sentAt: string }, L extends { sentAt: string }>(messages: readonly M[], lines: readonly L[]): (M | L)[] {
  if (lines.length === 0) return messages as (M | L)[]
  const out: (M | L)[] = []
  let i = 0, j = 0
  while (i < messages.length || j < lines.length) {
    if (j >= lines.length || (i < messages.length && Date.parse(messages[i].sentAt) <= Date.parse(lines[j].sentAt))) out.push(messages[i++])
    else out.push(lines[j++])
  }
  return out
}

// ---------------------------------------------------------------- community creation

/** The server's sectors. Optional at creation: no sector = a general community (verification can come later). */
export type SectorChoice = 'GOVERNMENT' | 'JOBS' | 'EDUCATION' | 'BUSINESS' | null
export function createCommunityBody<K extends string>(name: string, kind: K, sector: SectorChoice): { name: string; kind: K; sector?: Exclude<SectorChoice, null> } {
  const body: { name: string; kind: K; sector?: Exclude<SectorChoice, null> } = { name: name.trim().slice(0, 100), kind }
  if (sector) body.sector = sector
  return body
}
export function canCreateCommunity(name: string): boolean {
  return name.trim().length >= 1
}
