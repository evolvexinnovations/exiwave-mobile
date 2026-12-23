/**
 * WhatsApp-compatible text helpers, pure so they can be unit-tested.
 *
 * Formatting: *bold*, _italic_, ~strikethrough~, `inline code`, ```monospace```. A marker only counts
 * when it opens at a word start, the text right inside it isn't a space, and it closes before a
 * word end — so "2*3*4" and "snake_case_name" stay plain, like on WhatsApp.
 * Links (http/https/www) and @mentions are found too, so the bubble can make them tappable.
 */
export type Seg = { text: string; bold?: boolean; italic?: boolean; strike?: boolean; mono?: boolean; url?: string; mention?: boolean }

const URL_RE = /\b((?:https?:\/\/|www\.)[^\s<>"']+)/gi
const TRAILING = /[.,!?;:)\]}'"]+$/

/** URLs in the text, cleaned of trailing punctuation, with "https://" added to bare www links. */
export function findUrls(text: string | undefined): string[] {
  if (!text) return []
  const out: string[] = []
  for (const m of text.matchAll(URL_RE)) {
    const raw = m[1].replace(TRAILING, '')
    if (raw.length < 5) continue
    out.push(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
  }
  return out
}

const MARKERS: { ch: string; key: 'bold' | 'italic' | 'strike' | 'mono' }[] = [
  { ch: '*', key: 'bold' }, { ch: '_', key: 'italic' }, { ch: '~', key: 'strike' }, { ch: '`', key: 'mono' }
]
const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c)

function parseInline(text: string, base: Omit<Seg, 'text'>): Seg[] {
  const out: Seg[] = []
  let buf = ''
  let i = 0
  const flush = () => { if (buf) { out.push({ ...base, text: buf }); buf = '' } }
  while (i < text.length) {
    // ```monospace``` block
    if (text.startsWith('```', i)) {
      const end = text.indexOf('```', i + 3)
      if (end > i + 3) { flush(); out.push({ ...base, mono: true, text: text.slice(i + 3, end) }); i = end + 3; continue }
    }
    const mk = MARKERS.find((m) => m.ch === text[i])
    if (mk && !isWordChar(text[i - 1]) && text[i + 1] && text[i + 1] !== ' ' && text[i + 1] !== mk.ch) {
      // find a closing marker on the same line, preceded by a non-space and not followed by a word char
      let j = i + 1
      let close = -1
      while (j < text.length && text[j] !== '\n') {
        if (text[j] === mk.ch && text[j - 1] !== ' ' && !isWordChar(text[j + 1])) { close = j; break }
        j++
      }
      if (close > i + 1) {
        flush()
        const inner = text.slice(i + 1, close)
        if (mk.key === 'mono') out.push({ ...base, mono: true, text: inner })
        else out.push(...parseInline(inner, { ...base, [mk.key]: true }))
        i = close + 1
        continue
      }
    }
    buf += text[i]
    i++
  }
  flush()
  return out
}

/** Split text into styled segments: links first (never formatted inside), then formatting, then mentions. */
export function parseFormatted(text: string, mentionNames: string[] = []): Seg[] {
  const segs: Seg[] = []
  let last = 0
  for (const m of text.matchAll(URL_RE)) {
    const raw = m[1].replace(TRAILING, '')
    const start = m.index ?? 0
    if (start > last) segs.push(...parseInline(text.slice(last, start), {}))
    segs.push({ text: raw, url: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` })
    last = start + raw.length
  }
  if (last < text.length) segs.push(...parseInline(text.slice(last), {}))
  return mentionNames.length ? splitMentions(segs, mentionNames) : merge(segs)
}

function splitMentions(segs: Seg[], names: string[]): Seg[] {
  const tokens = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length).map((n) => `@${n}`)
  const out: Seg[] = []
  for (const s of segs) {
    if (s.url || s.mono) { out.push(s); continue }
    let rest = s.text
    while (rest) {
      let hit = -1, tok = ''
      for (const t of tokens) { const k = rest.indexOf(t); if (k !== -1 && (hit === -1 || k < hit)) { hit = k; tok = t } }
      if (hit === -1) { out.push({ ...s, text: rest }); break }
      if (hit > 0) out.push({ ...s, text: rest.slice(0, hit) })
      out.push({ ...s, text: tok, mention: true })
      rest = rest.slice(hit + tok.length)
    }
  }
  return merge(out)
}

function merge(segs: Seg[]): Seg[] {
  const out: Seg[] = []
  for (const s of segs) {
    const p = out[out.length - 1]
    if (p && !p.url && !s.url && !p.mention && !s.mention && !!p.bold === !!s.bold && !!p.italic === !!s.italic && !!p.strike === !!s.strike && !!p.mono === !!s.mono) p.text += s.text
    else out.push({ ...s })
  }
  return out
}

/** Text with formatting markers removed (for chat-list previews and notifications). */
export function plainText(text: string): string {
  return parseFormatted(text).map((s) => s.text).join('')
}

/** "@abc" being typed at the caret → where it starts and what's been typed after the @. */
export function activeMentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const m = /(^|\s)@([^\s@]{0,30})$/u.exec(before)
  if (!m) return null
  return { start: before.length - m[2].length - 1, query: m[2] }
}

/** Replace the "@abc" being typed with "@Full Name " and return the new caret position. */
export function insertMention(text: string, start: number, caret: number, name: string): { text: string; caret: number } {
  const ins = `@${name} `
  return { text: text.slice(0, start) + ins + text.slice(caret), caret: start + ins.length }
}

/** Keep only mentions whose "@Name" is still in the text when sending. */
export function mentionsInText(text: string, picked: { userId: string; name: string }[]): string[] {
  return [...new Set(picked.filter((p) => text.includes(`@${p.name}`)).map((p) => p.userId))]
}

/** WhatsApp: "Forwarded" once, "Forwarded many times" from 5 hops; such messages go to one chat at a time. */
export const MANY_TIMES = 5
export function nextForwardScore(b: { forwarded?: boolean; forwardScore?: number }): number {
  return (b.forwardScore ?? (b.forwarded ? 1 : 0)) + 1
}
export function isForwardedMany(b: { forwardScore?: number }): boolean {
  return (b.forwardScore ?? 0) >= MANY_TIMES
}
export const MAX_FORWARD_CHATS = 5

/** Ids of messages whose text (or file name / caption) contains the query, oldest first. */
export function searchMessages(msgs: { id: string; deleted?: boolean; body: { text?: string; fileName?: string } }[], q: string): string[] {
  const needle = q.trim().toLocaleLowerCase()
  if (needle.length < 1) return []
  return msgs.filter((m) => !m.deleted && `${m.body.text ?? ''} ${m.body.fileName ?? ''}`.toLocaleLowerCase().includes(needle)).map((m) => m.id)
}

export type ExportLine = { sentAt: string; fromMe: boolean; senderId: string; deleted?: boolean; body: { text?: string; fileName?: string; mimeType?: string; transferId?: string } }

/** WhatsApp's export format: "[30/10/26, 09:15] Name: message" — one line per message, media named, not attached. */
export function chatToText(title: string, msgs: ExportLine[], nameOf: (m: ExportLine) => string, labels: { deleted: string; media: string }): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = (iso: string) => { const d = new Date(iso); return `[${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}, ${pad(d.getHours())}:${pad(d.getMinutes())}]` }
  const lines = msgs.map((m) => {
    const what = m.deleted ? labels.deleted
      : m.body.transferId || m.body.mimeType ? `<${labels.media}: ${m.body.fileName ?? m.body.mimeType ?? ''}>${m.body.text ? ` ${plainText(m.body.text)}` : ''}`
      : plainText(m.body.text ?? '')
    return `${stamp(m.sentAt)} ${nameOf(m)}: ${what}`
  })
  return `${title}\n\n${lines.join('\n')}\n`
}


/** Pull the token out of anything the user might paste or scan: a full link, "exiwave://g/…" or the bare token. */
export function inviteTokenFrom(text: string): string | null {
  const t = text.trim()
  const m = /(?:\/g\/|exiwave:\/\/(?:g|join)\/)([A-Za-z0-9_-]{16,40})/.exec(t)
  if (m) return m[1]
  return /^[A-Za-z0-9_-]{16,40}$/.test(t) ? t : null
}

/** Call links: "https://…/call/<token>", "exiwave://call/<token>" or the bare token. */
export function callTokenFrom(text: string): string | null {
  const t = text.trim()
  const m = /(?:\/call\/|exiwave:\/\/call\/)([A-Za-z0-9_-]{20,40})/.exec(t)
  if (m) return m[1]
  return /^[A-Za-z0-9_-]{20,40}$/.test(t) ? t : null
}

/** Same rules as the server: 3–30 of a–z 0–9 . _, at least one letter, no leading/trailing/doubled dot or underscore. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@/, '')
}
export type UsernameIssue = 'length' | 'chars' | 'letter' | 'edges' | null
export function usernameIssue(u: string): UsernameIssue {
  if (u.length < 3 || u.length > 30) return 'length'
  if (!/^[a-z0-9._]+$/.test(u)) return 'chars'
  if (!/[a-z]/.test(u)) return 'letter'
  if (/^[._]|[._]$|[._]{2}/.test(u)) return 'edges'
  return null
}

/** Reactions on a channel post, biggest first, for the little pill under the post. */
export function topReactions(r: Record<string, number>, max = 3): { emojis: string[]; total: number } {
  const entries = Object.entries(r).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  return { emojis: entries.slice(0, max).map(([e]) => e), total: entries.reduce((s, [, n]) => s + n, 0) }
}

/** "1.2K followers" style counts. */
export function compactCount(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}K`
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}
