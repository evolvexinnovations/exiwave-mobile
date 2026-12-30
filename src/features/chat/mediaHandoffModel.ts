// 30 Dec (owner: web photos / stickers "no longer on the ExiWave server" — "we have to deal with this"). Pure parts of
// the phone → web media hand-off; the I/O lives in mediaHandoff.ts.

/** ExiWave Web → my phone: "send me these files again" (end-to-end encrypted, my own devices only). */
export const MEDIA_REQUEST = 'media-request'
/** My phone → my other devices: fresh copies of the asked-for files (new transfer, new key). */
export const MEDIA_REPLY = 'media-reply'
export const MAX_ITEMS_PER_REQUEST = 20
export const MAX_HANDOFF_BYTES = 25 * 1024 * 1024
/** A file is served at most once per this long (a web that keeps asking can't make the phone upload in a loop). */
export const SERVE_AGAIN_AFTER_MS = 10 * 60_000

export type MediaRequestItem = { transferId: string }
export type MediaReplyItem = { of: string; transferId?: string; mediaKey?: string; mediaNonce?: string; size?: number; missing?: true }

const ID = /^[0-9a-fA-F-]{8,64}$/

/** The asked-for transfer ids (well-formed, no repeats, at most 20); anything else is ignored. */
export function parseMediaRequest(body: unknown): MediaRequestItem[] {
  const list = (body as { mediaRequest?: unknown } | null)?.mediaRequest
  if (!Array.isArray(list)) return []
  const out: MediaRequestItem[] = []
  for (const x of list) {
    const id = (x as { transferId?: unknown } | null)?.transferId
    if (typeof id !== 'string' || !ID.test(id) || out.some((o) => o.transferId === id)) continue
    out.push({ transferId: id })
    if (out.length >= MAX_ITEMS_PER_REQUEST) break
  }
  return out
}

/** The phone's stored file for a transfer: files are named "<transferId>__<file name>" (localMedia.ts). */
export function storedNameFor(names: readonly string[], transferId: string): string | null {
  const prefix = `${transferId}__`
  return names.find((n) => n.startsWith(prefix)) ?? null
}

/** Whether a transfer may be served now, given when it was last served. */
export function mayServe(lastServedAt: number | undefined, now: number): boolean {
  return lastServedAt === undefined || now - lastServedAt >= SERVE_AGAIN_AFTER_MS
}
