/**
 * 28 Dec (tester row 31 + owner's mockup): several photos / GIFs / videos sent together show as ONE album message —
 * a 2×2 grid, "+N" on the fourth tile for the rest, "11 photos & GIFs" with the time and ticks underneath, and a tap
 * opens every item in order. Each item is still its own message (sending is unchanged); the chat only groups how
 * they are drawn. Pure: no React Native.
 */

/** Items sent together arrive within this time of each other. */
export const ALBUM_GAP_MS = 60_000
/** Two or more grouped items make an album. */
export const ALBUM_MIN = 2

export interface AlbumCandidate {
  id: string
  senderId?: string | null
  fromMe?: boolean
  sentAt: string
  deleted?: boolean
  undecryptable?: boolean
  localUri?: string | null
  body: {
    kind?: string; text?: string; transferId?: string; mimeType?: string; replyTo?: unknown; viewOnce?: boolean
    sticker?: boolean; videoNote?: boolean; voice?: unknown; gif?: unknown; system?: unknown
  }
}

export type AlbumItemKind = 'photo' | 'gif' | 'video'

/** A plain photo / GIF / video with no caption, reply, view-once, sticker or video-note: may join an album. */
export function albumKindOf(m: AlbumCandidate, allowCaption = false): AlbumItemKind | null {
  const b = m.body
  if (!b || m.deleted || m.undecryptable || b.kind === 'system' || b.system) return null
  if (b.sticker || b.videoNote || b.voice || b.viewOnce || b.replyTo || b.gif) return null
  if (!allowCaption && (b.text ?? '').trim()) return null
  if (!b.transferId && !m.localUri) return null
  const mime = b.mimeType ?? ''
  if (mime === 'image/gif') return 'gif'
  if (mime.startsWith('image/')) return 'photo'
  if (mime.startsWith('video/')) return 'video'
  return null
}

const dayOf = (iso: string) => (iso ?? '').slice(0, 10)

export interface Albums {
  /** The album's newest message id (the one drawn) → every item id, oldest first. */
  byHead: Map<string, string[]>
  /** Items drawn inside an album, not on their own (every item except the head). */
  hidden: Set<string>
  /** Any item id → its album's head id. */
  headOf: Map<string, string>
}

/**
 * Group runs of album items (rows in time order, oldest first): same sender, same day, each within
 * {@link ALBUM_GAP_MS} of the one before, nothing else in between.
 */
export function groupAlbums(rows: AlbumCandidate[]): Albums {
  const byHead = new Map<string, string[]>()
  const hidden = new Set<string>()
  const headOf = new Map<string, string>()
  let run: AlbumCandidate[] = []
  const close = () => {
    if (run.length >= ALBUM_MIN) {
      const ids = run.map((m) => m.id)
      const head = ids[ids.length - 1]
      byHead.set(head, ids)
      for (const id of ids) { headOf.set(id, head); if (id !== head) hidden.add(id) }
    }
    run = []
  }
  for (const m of rows) {
    // 29 Dec (tester row 57): several photos sent with a caption carry it on the FIRST one. That photo may start an
    // album (the caption shows under the grid) instead of standing alone, big, above the rest.
    const captioned = !albumKindOf(m) && !!albumKindOf(m, true)
    if (captioned) { close(); run.push(m); continue }
    if (!albumKindOf(m)) { close(); continue }
    const prev = run[run.length - 1]
    const joins = !!prev && (prev.senderId ?? '') === (m.senderId ?? '') && !!prev.fromMe === !!m.fromMe
      && dayOf(prev.sentAt) === dayOf(m.sentAt)
      && Math.abs(Date.parse(m.sentAt) - Date.parse(prev.sentAt)) <= ALBUM_GAP_MS
    if (!joins) close()
    run.push(m)
  }
  close()
  return { byHead, hidden, headOf }
}

/** Up to four tiles; the fourth carries "+N" for the rest. */
export function albumTiles<T>(items: T[]): { shown: T[]; more: number } {
  if (items.length <= 4) return { shown: items, more: 0 }
  return { shown: items.slice(0, 4), more: items.length - 4 }
}

/** Which words describe the album: "photos", "photos & GIFs", "videos", "photos & videos", "GIFs", "items". */
export type AlbumLabel = 'photos' | 'gifs' | 'videos' | 'photosGifs' | 'photosVideos' | 'items'
export function albumLabelOf(kinds: AlbumItemKind[]): AlbumLabel {
  const has = (k: AlbumItemKind) => kinds.includes(k)
  const photo = has('photo'), gif = has('gif'), video = has('video')
  if (video && !photo && !gif) return 'videos'
  if (gif && !photo && !video) return 'gifs'
  if (photo && !gif && !video) return 'photos'
  if (!video) return 'photosGifs'
  if (photo && !gif) return 'photosVideos'
  return 'items'
}

/** The album's caption: the text of its first item, if any (row 57). */
export function albumCaption(items: { body: { text?: string } }[]): string {
  return (items[0]?.body.text ?? '').trim()
}
