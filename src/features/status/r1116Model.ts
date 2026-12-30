/**
 * Pure helpers for the 16 Nov Status fixes (no React Native — tested in test/r1116-status.test.ts):
 * status time labels, likes in "Viewed by", "Allow sharing", the media picker grid and the text editor height.
 */
import type { StatusBody } from './model'

// ---------------------------------------------------------------- time label (row 38)

/**
 * Parses a server timestamp. The server sends UTC instants ("2026-11-16T05:00:00.123456Z"), but a value
 * without a zone ("2026-11-16T05:00:00") must also be read as UTC — `new Date()` reads it as LOCAL time,
 * which in India shifts it 5½ hours back and turns an early-morning status into "Yesterday". Fractions
 * longer than milliseconds are cut (some JS engines refuse them).
 */
export function parseStatusTime(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null
  let s = iso.trim()
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(s)
  if (m) {
    const frac = m[3] ? m[3].slice(0, 4).padEnd(4, '0') : ''
    let zone = m[4] ?? 'Z'
    if (/^[+-]\d{4}$/.test(zone)) zone = `${zone.slice(0, 3)}:${zone.slice(3)}`
    const time = m[2].length === 5 ? `${m[2]}:00` : m[2]
    s = `${m[1]}T${time}${frac}${zone.toUpperCase() === 'Z' ? 'Z' : zone}`
  }
  const t = Date.parse(s)
  return Number.isNaN(t) ? null : t
}

/** Calendar days from `a` to `b` in the phone's own time zone (DST-safe: compares local dates, not 24 h blocks). */
export function calendarDayDiff(a: Date, b: Date): number {
  const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())
  const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())
  return Math.round((db - da) / 86_400_000)
}

export type TimeLabels = { today: string; yesterday: string; date: string }
export type TimeFormat = { time: (d: Date) => string; date: (d: Date) => string }

/**
 * "Today, 10:30 AM" / "Yesterday, 6:45 PM" / "14 Nov, 9:05 PM" (labels carry `{time}` / `{date}`).
 * A time slightly in the future (phone clock behind the server's) still counts as today.
 */
export function statusTimeLabel(iso: string | null | undefined, nowMs: number, fmt: TimeFormat, labels: TimeLabels): string {
  const t = parseStatusTime(iso)
  if (t == null) return ''
  const when = new Date(Math.min(t, nowMs))
  const diff = calendarDayDiff(when, new Date(nowMs))
  const time = fmt.time(when)
  if (diff <= 0) return labels.today.replace('{time}', time)
  if (diff === 1) return labels.yesterday.replace('{time}', time)
  return labels.date.replace('{date}', fmt.date(when)).replace('{time}', time)
}

// ---------------------------------------------------------------- likes (row 33)

export type ViewEntry = { userId: string; viewedAt?: string | null; liked?: boolean | null }
/** What the server's own-status view may carry: `viewers` (old) and, on the new server, `views` + `likes`. */
export type OwnViews = { viewers?: string[] | null; views?: ViewEntry[] | null; likes?: string[] | null; likeCount?: number | null; viewCount?: number | null }
export type ViewerRow = { id: string; liked: boolean; viewedAt?: string }

/** One row per viewer (never twice), people who liked first, then newest view first, then the server's order. */
export function viewerEntries(s: OwnViews | null | undefined): ViewerRow[] {
  if (!s) return []
  const rows = new Map<string, ViewerRow>()
  const order: string[] = []
  const add = (id: string, liked: boolean, viewedAt?: string | null) => {
    if (!id) return
    const cur = rows.get(id)
    if (cur) { cur.liked = cur.liked || liked; if (!cur.viewedAt && viewedAt) cur.viewedAt = viewedAt; return }
    rows.set(id, { id, liked, ...(viewedAt ? { viewedAt } : {}) }); order.push(id)
  }
  for (const v of Array.isArray(s.views) ? s.views : []) if (v && typeof v.userId === 'string') add(v.userId, v.liked === true, v.viewedAt)
  for (const id of Array.isArray(s.viewers) ? s.viewers : []) if (typeof id === 'string') add(id, false)
  for (const id of Array.isArray(s.likes) ? s.likes : []) if (typeof id === 'string') add(id, true)
  const pos = new Map(order.map((id, i) => [id, i]))
  return order.map((id) => rows.get(id)!).sort((a, b) => {
    if (a.liked !== b.liked) return a.liked ? -1 : 1
    const ta = a.viewedAt ? parseStatusTime(a.viewedAt) ?? 0 : 0
    const tb = b.viewedAt ? parseStatusTime(b.viewedAt) ?? 0 : 0
    if (ta !== tb) return tb - ta
    return (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0)
  })
}

/** Likes on one of my statuses: the server's count, or the people marked liked (old server: 0). */
export function likeCount(s: OwnViews | null | undefined): number {
  if (!s) return 0
  const fromRows = viewerEntries(s).filter((r) => r.liked).length
  return Math.max(typeof s.likeCount === 'number' && s.likeCount > 0 ? s.likeCount : 0, fromRows)
}

/** Optimistic like toggle: the new state, and whether the server must be told (never for my own status). */
export function nextLike(current: boolean, own: boolean): { liked: boolean; call: 'like' | 'unlike' | null } {
  if (own) return { liked: current, call: null }
  return current ? { liked: false, call: 'unlike' } : { liked: true, call: 'like' }
}

/** HTTP statuses that mean "this server doesn't have likes yet" (old server) — fail quietly, no retry. */
export function likeUnsupported(httpStatus: number | null | undefined): boolean {
  return httpStatus === 404 || httpStatus === 405 || httpStatus === 501
}

// ---------------------------------------------------------------- allow sharing (row 36)

/**
 * The author's "Allow sharing" travels INSIDE the status body (the server only stores it opaquely), so
 * the app can hide Share / Save without a server change. Only `false` is written (older statuses and
 * older apps = allowed, like before).
 */
export function withAllowShare<T extends object>(body: T, allowShare: boolean): T & { allowShare?: false } {
  return allowShare ? body : { ...body, allowShare: false as const }
}

/** May this viewer share / forward / save the status? Always for my own. */
export function canShareStatus(body: Pick<StatusBody, 'kind'> & { allowShare?: boolean } | null | undefined, own: boolean): boolean {
  if (own) return true
  if (!body) return false
  return body.allowShare !== false
}

// ---------------------------------------------------------------- media picker (row 55)

export type GalleryAsset = { id: string; uri: string; mediaType: string; width: number; height: number; duration?: number; filename?: string; creationTime?: number }

/** Appends a page of gallery items without duplicates (paging can overlap when new photos arrive). */
export function mergeGalleryPages<T extends { id: string }>(prev: T[], next: T[]): T[] {
  const seen = new Set(prev.map((x) => x.id))
  const out = [...prev]
  for (const x of next) if (!seen.has(x.id)) { seen.add(x.id); out.push(x) }
  return out
}

/** "0:07", "1:05", "1:02:03" for a gallery video's length in seconds. */
export function clipLength(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(seconds ?? 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Image MIME from a file name (gallery assets give a name, not a type). */
export function imageMimeFromName(name: string | null | undefined): string {
  const ext = (name ?? '').toLowerCase().split('.').pop() ?? ''
  if (ext === 'png') return 'image/png'
  if (ext === 'webp') return 'image/webp'
  if (ext === 'gif') return 'image/gif'
  if (ext === 'heic' || ext === 'heif') return 'image/heic'
  return 'image/jpeg'
}

/** Square tile size for an N-column grid with gaps, never below 60 px. */
export function gridTileSize(width: number, columns: number, gap: number, padding: number): number {
  const cols = Math.max(1, Math.floor(columns))
  return Math.max(60, Math.floor((width - padding * 2 - gap * (cols - 1)) / cols))
}

// ---------------------------------------------------------------- text editor (rows 98–100)

/**
 * The status text box's maximum height: whatever the canvas has left (it shrinks when the keyboard opens)
 * minus the "N characters left" line, so the line being typed is always above the keyboard. The box then
 * scrolls inside itself (the caret stays visible).
 */
export function editorMaxHeight(canvasHeight: number, counterShown: boolean, lineHeight: number): number {
  const reserve = (counterShown ? 26 : 0) + 16
  return Math.max(lineHeight * 2, Math.floor(canvasHeight - reserve))
}
