/**
 * 24 Dec (tester rows 36–37): pure rules for syncing the phone's "My stickers" with the server, so stickers saved on
 * the phone appear on ExiWave Web and the other way round. Ids are shared: emoji_<emoji>, sha_<hash of the file>, gif_<id>.
 */
export type ServerSticker = {
  key: string; kind: 'EMOJI' | 'GIF' | 'IMAGE'; emoji?: string | null
  gif?: { id: string; previewUrl: string; gifUrl?: string | null; gifMime?: string | null; width?: number | null; height?: number | null } | null
  mime?: string | null; width?: number | null; height?: number | null; favourite: boolean; createdByMe: boolean; updatedAt: string
}
export type LocalSticker = { id: string; uri: string; emoji?: string; made?: boolean }
export type SyncMemo = { synced: string[]; keys: Record<string, string> }   // server keys seen before; local id → server key

export const EMPTY_MEMO: SyncMemo = { synced: [], keys: {} }

/** The server key of a local sticker, if it's known without reading the file. */
export function keyOf(s: LocalSticker, memo: SyncMemo): string | null {
  if (s.emoji) return `emoji_${s.emoji.trim()}`
  if (/^(sha_[0-9a-f]{32}|gif_[A-Za-z0-9_-]+)$/.test(s.id)) return s.id
  return memo.keys[s.id] ?? null
}

export type Plan<T extends LocalSticker = LocalSticker> = {
  upload: T[]                     // on this phone, not on the server yet (and never removed elsewhere)
  removeLocal: T[]                // were on the server before, deleted on another device
  addLocal: ServerSticker[]       // on the server, not on this phone
}

/** What to do after reading the server's list. */
export function plan<T extends LocalSticker>(local: T[], server: ServerSticker[], memo: SyncMemo): Plan<T> {
  const onServer = new Set(server.map((x) => x.key))
  const seen = new Set(memo.synced)
  const upload: T[] = [], removeLocal: T[] = []
  const localKeys = new Set<string>()
  for (const s of local) {
    const k = keyOf(s, memo)
    if (k) localKeys.add(k)
    if (k && onServer.has(k)) continue
    if (k && seen.has(k)) removeLocal.push(s)
    else upload.push(s)
  }
  const addLocal = server.filter((x) => !localKeys.has(x.key) && (x.kind !== 'GIF' || !!x.gif?.previewUrl))
  return { upload, removeLocal, addLocal }
}

/** Local stickers added / removed between two snapshots of the list. */
export function diff<T extends LocalSticker>(before: T[], after: T[]) {
  const b = new Set(before.map((s) => s.id)), a = new Set(after.map((s) => s.id))
  return { added: after.filter((s) => !b.has(s.id)), removed: before.filter((s) => !a.has(s.id)) }
}

export function extFor(mime?: string | null): string {
  if (mime === 'image/gif') return 'gif'
  if (mime === 'image/png') return 'png'
  if (mime === 'image/jpeg') return 'jpg'
  return 'webp'
}
export function mimeForUri(uri: string): string {
  const e = (uri.split('?')[0].split('.').pop() ?? '').toLowerCase()
  return e === 'gif' ? 'image/gif' : e === 'png' ? 'image/png' : e === 'jpg' || e === 'jpeg' ? 'image/jpeg' : 'image/webp'
}
