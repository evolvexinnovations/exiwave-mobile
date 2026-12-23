// Pure logic for the 23 Nov 2026 tester round (Chat). No React Native imports: unit-tested in test/r1123-chat.test.ts.
import type { RChat23Key } from '../../core/i18n/extra/r1123Chat'

// ---------------------------------------------------------------- disappearing messages (rows 13, 64–69)

const HOUR = 3600
const DAY = 24 * HOUR
/** The timer menu, in WhatsApp's order: 24 hours, 7 days, 30 days, Off (row 65). */
export const TIMER_CHOICES: readonly number[] = [DAY, 7 * DAY, 30 * DAY, 0]

/** The label key of a timer, or null for an unusual value (then use `timerFallback`). 90 days stays readable for older phones. */
export function timerKey(seconds: number | undefined): RChat23Key | null {
  const s = seconds ?? 0
  if (s <= 0) return 'rc23.t.off'
  if (s === DAY) return 'rc23.t.24h'
  if (s === 7 * DAY) return 'rc23.t.7d'
  if (s === 30 * DAY) return 'rc23.t.30d'
  if (s === 90 * DAY) return 'rc23.t.90d'
  return null
}

/** "{n} hours" / "{n} days" for a timer that isn't one of the menu's. */
export function timerFallback(seconds: number): { key: 'rc23.t.hours' | 'rc23.t.days'; n: number } {
  return seconds % DAY === 0 ? { key: 'rc23.t.days', n: seconds / DAY } : { key: 'rc23.t.hours', n: Math.max(1, Math.round(seconds / HOUR)) }
}

/** Human label for a timer with a translator. */
export function timerText(seconds: number | undefined, tr: (k: RChat23Key) => string): string {
  const k = timerKey(seconds)
  if (k) return tr(k)
  const f = timerFallback(seconds ?? 0)
  return tr(f.key).replace('{n}', String(f.n))
}

export type TimerEvent = 'on' | 'changed' | 'off'
/** What a timer change means for the chat line; null when nothing changed. */
export function timerEvent(prev: number | undefined, next: number): TimerEvent | null {
  const p = prev && prev > 0 ? prev : 0
  const n = next > 0 ? next : 0
  if (p === n) return null
  if (n === 0) return 'off'
  return p === 0 ? 'on' : 'changed'
}

/**
 * The line both phones show: "You turned on disappearing messages." on the phone that changed it,
 * "<saved name> turned on disappearing messages." on the other (rows 64–67).
 */
export function timerLineKey(ev: TimerEvent, fromMe: boolean): RChat23Key {
  if (ev === 'on') return fromMe ? 'rc23.line.youOn' : 'rc23.line.nameOn'
  if (ev === 'changed') return fromMe ? 'rc23.line.youChanged' : 'rc23.line.nameChanged'
  return fromMe ? 'rc23.line.youOff' : 'rc23.line.nameOff'
}

/** Chat-list preview of a timer line (no names: the list draws the person's name itself only for messages). */
export function timerPreviewKey(ev: TimerEvent): RChat23Key {
  return ev === 'on' ? 'rc23.preview.on' : ev === 'changed' ? 'rc23.preview.changed' : 'rc23.preview.off'
}

/** Body.system of a local timer line. `on` mirrors "timer is on" so older renderers still read it sensibly. */
export interface TimerSystem { type: 'timer'; on: boolean; by: string; ttl: number; prev: number }
export function isTimerSystem(s: unknown): s is TimerSystem {
  return !!s && typeof s === 'object' && (s as { type?: unknown }).type === 'timer' && typeof (s as { ttl?: unknown }).ttl === 'number'
}
export function timerSystem(by: string, prev: number | undefined, ttl: number): TimerSystem {
  const t = ttl > 0 ? ttl : 0
  return { type: 'timer', on: t > 0, by, ttl: t, prev: prev && prev > 0 ? prev : 0 }
}

/** Fill "{name}" / "{time}" in a line. */
export function fillLine(template: string, vars: { name?: string; time?: string }): string {
  return template.replace('{name}', vars.name ?? '').replace('{time}', vars.time ?? '')
}

// ---------------------------------------------------------------- reply previews (rows 54–59)

export type ReplyKind = 'text' | 'photo' | 'gif' | 'video' | 'videonote' | 'voice' | 'audio' | 'sticker' | 'pdf' | 'doc' | 'sheet' | 'slides' | 'zip' | 'file'

export interface ReplyBodyLike {
  text?: string; mimeType?: string; fileName?: string; transferId?: string; sticker?: boolean; videoNote?: boolean
  durationMs?: number; viewOnce?: boolean; kind?: string; waveform?: number[]
}

/** File extension in capitals ("PDF", "DOCX"), or '' when there is none. */
export function fileExt(name: string | undefined): string {
  const n = (name ?? '').trim()
  const dot = n.lastIndexOf('.')
  if (dot <= 0 || dot === n.length - 1) return ''
  const ext = n.slice(dot + 1)
  return /^[A-Za-z0-9]{1,8}$/.test(ext) ? ext.toUpperCase() : ''
}

const DOC_EXT = new Set(['DOC', 'DOCX', 'ODT', 'RTF', 'TXT', 'PAGES'])
const SHEET_EXT = new Set(['XLS', 'XLSX', 'ODS', 'CSV', 'NUMBERS'])
const SLIDE_EXT = new Set(['PPT', 'PPTX', 'ODP', 'KEY'])
const ZIP_EXT = new Set(['ZIP', 'RAR', '7Z', 'TAR', 'GZ', 'TGZ', 'BZ2', 'XZ'])

/** What kind of message is being replied to, for the composer's reply bar. Messages without media are 'text'. */
export function replyKindOf(b: ReplyBodyLike): ReplyKind {
  const mime = (b.mimeType ?? '').toLowerCase()
  const hasMedia = !!(b.transferId || b.mimeType || b.fileName)
  if (!hasMedia) return 'text'
  if (b.sticker) return 'sticker'
  if (mime.startsWith('video/')) return b.videoNote ? 'videonote' : 'video'
  if (mime === 'image/gif') return 'gif'
  if (mime.startsWith('image/')) return 'photo'
  if (mime.startsWith('audio/')) return b.waveform?.length || /^voice_/i.test(b.fileName ?? '') ? 'voice' : 'audio'
  const ext = fileExt(b.fileName)
  if (mime === 'application/pdf' || ext === 'PDF') return 'pdf'
  if (DOC_EXT.has(ext) || mime.includes('wordprocessingml') || mime === 'application/msword' || mime === 'application/rtf' || mime === 'text/plain') return 'doc'
  if (SHEET_EXT.has(ext) || mime.includes('spreadsheetml') || mime === 'application/vnd.ms-excel' || mime === 'text/csv') return 'sheet'
  if (SLIDE_EXT.has(ext) || mime.includes('presentationml') || mime === 'application/vnd.ms-powerpoint') return 'slides'
  if (ZIP_EXT.has(ext) || mime.includes('zip') || mime.includes('compressed') || mime.includes('x-tar') || mime.includes('x-7z') || mime.includes('x-rar')) return 'zip'
  return 'file'
}

/** Ionicons name for each kind (PDF/DOC/ZIP/other get their own icon, row 55–57). */
export function replyIcon(kind: ReplyKind): string {
  switch (kind) {
    case 'photo': return 'image'
    case 'gif': return 'images'
    case 'video': return 'videocam'
    case 'videonote': return 'radio-button-on'
    case 'voice': return 'mic'
    case 'audio': return 'musical-notes'
    case 'sticker': return 'happy'
    case 'pdf': return 'document-text'
    case 'doc': return 'document'
    case 'sheet': return 'grid'
    case 'slides': return 'easel'
    case 'zip': return 'file-tray-stacked'
    case 'file': return 'document-attach'
    default: return 'chatbubble'
  }
}

/** Brand-ish tile colour per file kind (on a white glyph). */
export function fileTint(kind: ReplyKind): string {
  switch (kind) {
    case 'pdf': return '#E5484D'
    case 'doc': return '#2F6FEB'
    case 'sheet': return '#1F9D55'
    case 'slides': return '#E8590C'
    case 'zip': return '#8E6C3A'
    default: return '#6B7280'
  }
}

/** Does the reply bar show a picture (photo/GIF/sticker) or a video frame for this kind? */
export function hasThumb(kind: ReplyKind): boolean {
  return kind === 'photo' || kind === 'gif' || kind === 'sticker' || kind === 'video' || kind === 'videonote'
}

/** Label key for media kinds; files use their original name instead (null). */
export function replyLabelKey(kind: ReplyKind): RChat23Key | null {
  switch (kind) {
    case 'photo': return 'rc23.reply.photo'
    case 'gif': return 'rc23.reply.gif'
    case 'video': return 'rc23.reply.video'
    case 'videonote': return 'rc23.reply.videonote'
    case 'voice': return 'rc23.reply.voice'
    case 'audio': return 'rc23.reply.audio'
    case 'sticker': return 'rc23.reply.sticker'
    default: return null
  }
}

export interface ReplyPreview { kind: ReplyKind; label: string; icon: string; durationMs?: number; ext?: string; caption?: string; isFile: boolean }

/**
 * Everything the reply bar shows for a message: "Photo" / "Video" + duration / the original file name with its
 * extension and icon. `fallback` is the plain preview used for text and rich messages (location, poll…).
 */
export function replyPreview(b: ReplyBodyLike, tr: (k: RChat23Key) => string, fallback: string): ReplyPreview {
  const kind = replyKindOf(b)
  if (kind === 'text') return { kind, label: fallback, icon: replyIcon(kind), isFile: false }
  const key = replyLabelKey(kind)
  const isFile = key === null
  const label = isFile ? (b.fileName?.trim() || tr('rc23.reply.file')) : tr(key!)
  const caption = b.text?.trim() || undefined
  return {
    kind, label, icon: replyIcon(kind), isFile,
    ...(b.durationMs && (kind === 'video' || kind === 'videonote' || kind === 'voice' || kind === 'audio') ? { durationMs: b.durationMs } : {}),
    ...(isFile && fileExt(b.fileName) ? { ext: fileExt(b.fileName) } : {}),
    ...(caption && !isFile ? { caption } : {})
  }
}

/** m:ss for the reply bar's duration. */
export function shortDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The text a reply carries for the quote: "📷 Photo" / "🎥 Video" / "📄 Report.pdf", with the caption if any. */
export function replyQuoteText(p: ReplyPreview): string {
  if (p.kind === 'text') return p.label
  const emoji: Record<ReplyKind, string> = { text: '', photo: '📷', gif: '🎞️', video: '🎥', videonote: '📹', voice: '🎤', audio: '🎵', sticker: '🏷️', pdf: '📄', doc: '📄', sheet: '📊', slides: '📽️', zip: '🗜️', file: '📎' }
  const head = `${emoji[p.kind]} ${p.label}`.trim()
  return p.caption ? `${head} · ${p.caption}` : head
}

// ---------------------------------------------------------------- status replies (rows 62, 63)

/** The status a reply quotes ("status:<id>"), or null. */
export function statusIdOfReply(replyId: string | undefined): string | null {
  if (!replyId || !replyId.startsWith('status:')) return null
  const id = replyId.slice('status:'.length).trim()
  return id || null
}

/**
 * Whose status it was, as the status viewer's `author` param: I replied to their status → the peer;
 * they replied to mine → 'me' (the viewer's own-stories mode).
 */
export function statusAuthorParam(replyFromMe: boolean, peerId: string): string {
  return replyFromMe ? peerId : 'me'
}

/** The quoted part after "Status · " in a status reply's quote text. */
export function statusQuoteDetail(text: string | undefined): string {
  const t = (text ?? '').trim()
  const i = t.indexOf(' · ')
  return i >= 0 ? t.slice(i + 3).trim() : t
}

// ---------------------------------------------------------------- group Message info (rows 81, 126)

export type ReceiptMap = Record<string, { state: 'delivered' | 'read'; at?: string }>
export interface InfoBuckets { readBy: { userId: string; at?: string }[]; deliveredTo: { userId: string; at?: string }[]; notDelivered: string[] }

/**
 * Who read, who got it, who hasn't got it yet. A member moves from "Delivered to" to "Read by" as soon as their
 * READ receipt arrives (row 81); members with no receipt at all are "Not delivered" until their phone comes
 * online (row 126). Only members who were in the group when the message was sent count as "Not delivered".
 */
export function messageInfoBuckets(receipts: ReceiptMap | undefined, members: { userId: string; joinedAt?: string }[] | undefined, myId: string | null, sentAt: string): InfoBuckets {
  const r = receipts ?? {}
  const readBy: InfoBuckets['readBy'] = []
  const deliveredTo: InfoBuckets['deliveredTo'] = []
  for (const [uid, v] of Object.entries(r)) {
    if (uid === myId) continue
    if (v.state === 'read') readBy.push({ userId: uid, at: v.at })
    else deliveredTo.push({ userId: uid, at: v.at })
  }
  const sent = Date.parse(sentAt)
  const notDelivered = (members ?? [])
    .filter((m) => m.userId !== myId && !r[m.userId])
    .filter((m) => { const j = Date.parse(m.joinedAt ?? ''); return !Number.isFinite(j) || !Number.isFinite(sent) || j <= sent })
    .map((m) => m.userId)
  const byTime = (a: { at?: string }, b: { at?: string }) => (b.at ?? '').localeCompare(a.at ?? '')
  return { readBy: readBy.sort(byTime), deliveredTo: deliveredTo.sort(byTime), notDelivered }
}

// ---------------------------------------------------------------- privacy refusal (row 117)

/** The explanation for the server's `details.reason` when a message was refused (never reveals a block). */
export function denialKey(reason: string | undefined | null): RChat23Key {
  switch (reason) {
    case 'SELECTED_ONLY': return 'rc23.deny.selected'
    case 'CONTACTS_ONLY': return 'rc23.deny.contacts'
    case 'NOBODY': return 'rc23.deny.nobody'
    case 'NOT_NOW': return 'rc23.deny.notNow'
    case 'YOU_BLOCKED': return 'rc23.deny.youBlocked'
    default: return 'rc23.deny.generic'
  }
}

/** Is this error the recipient's privacy refusing the message? Returns its reason ('' = no reason given). */
export function privacyRefusal(e: unknown): string | null {
  const x = e as { kind?: string; code?: string | null; details?: Record<string, string> } | null
  if (!x || typeof x !== 'object') return null
  if (x.kind !== 'COMMUNICATION_NOT_ALLOWED' && x.code !== 'COMMUNICATION_NOT_ALLOWED') return null
  return x.details?.reason ?? ''
}

// ---------------------------------------------------------------- @mentions (row 127)

/** "@All" (or the older "@everyone") anywhere in the text, as a word. */
export function mentionsAll(text: string): boolean {
  return /(^|\s)@(all|everyone)(?![\p{L}\p{N}_])/iu.test(text)
}

/** Does the "@All" row match what's typed after "@"? */
export function allMatches(query: string): boolean {
  const q = query.toLocaleLowerCase()
  return 'all'.startsWith(q) || 'everyone'.startsWith(q)
}

/** Names to highlight in a message: the sender's labels, the receiver's names for the ids, and @All. */
export function highlightNames(labels: string[] | undefined, ids: string[] | undefined, nameOf: (id: string) => string, all: boolean): string[] {
  const out = [...(labels ?? []), ...(ids ?? []).map(nameOf)]
  if (all) out.push('All', 'all', 'everyone')
  return [...new Set(out.filter(Boolean))]
}

/**
 * 17 Dec (tester TC24): each reader sees an @mention under THEIR OWN name for that person (their saved contact
 * name, or their own profile name when it's them) — not the name the sender had saved. The text carries the
 * sender's label ("@Swetha Exi"); the message also carries who it is (ids, same order), so the label is swapped
 * for this phone's name. Longer labels first, so "@Swetha Exi" isn't half-replaced by a label "Swetha".
 */
export function localizeMentions(text: string, labels: string[] | undefined, ids: string[] | undefined, nameOf: (id: string) => string): string {
  if (!text || !labels?.length || !ids?.length) return text
  const pairs = labels.map((label, i) => ({ label, id: ids[i] })).filter((p) => p.label && p.id).sort((a, b) => b.label.length - a.label.length)
  const out: string[] = []
  let rest = text
  // Replace left to right, at each "@" trying the longest label that fits and ends at a word boundary.
  for (let i = rest.indexOf('@'); i >= 0; i = rest.indexOf('@')) {
    out.push(rest.slice(0, i))
    const after = rest.slice(i + 1)
    const hit = pairs.find((p) => after.startsWith(p.label) && !/^[\p{L}\p{N}_]/u.test(after.slice(p.label.length)))
    if (hit) {
      const name = nameOf(hit.id) || hit.label
      out.push('@' + name)
      rest = after.slice(hit.label.length)
    } else { out.push('@'); rest = after }
  }
  out.push(rest)
  return out.join('')
}

/** Is this group message an @mention of me ('me'), an @All ('all'), or neither? */
export function mentionOf(body: { mentions?: string[]; mentionAll?: boolean }, myId: string | null): 'me' | 'all' | null {
  if (myId && body.mentions?.includes(myId)) return 'me'
  if (body.mentionAll) return 'all'
  return null
}

/** The ids the server needs for mention pushes (never text). */
export function mentionWire(o: { mentions?: string[]; mentionAll?: boolean } | undefined): { mentions?: string[]; mentionAll?: boolean } {
  if (!o) return {}
  return {
    ...(o.mentions?.length ? { mentions: [...new Set(o.mentions)].slice(0, 256) } : {}),
    ...(o.mentionAll ? { mentionAll: true } : {})
  }
}

// ---------------------------------------------------------------- locked chats back (row 52)

/** Back from a chat: pop it when there is a screen under it; otherwise let the system handle it. */
export function backAction(canGoBack: boolean): 'pop' | 'system' {
  return canGoBack ? 'pop' : 'system'
}
