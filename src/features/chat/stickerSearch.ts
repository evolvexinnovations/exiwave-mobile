import { apiGet } from '../../core/http/client'

/**
 * Online stickers and GIFs, searched through the ExiWave server (it holds the GIF provider's key, so no
 * key ships inside the app). When the server has no key it answers `available: false` and the tabs
 * show "not available".
 *
 * Sending: the chosen item's bytes are downloaded and sent as a normal end-to-end encrypted image
 * attachment (stickers flagged `sticker`), so the receiver (and your backup) never contacts the provider.
 */
export const stickerSearchEnabled = true

export interface NetSticker { id: string; thumb: string; /** GIF thumbnail, used if the WebP one fails to decode on the phone. */ thumbGif?: string; url: string; mime: 'image/webp' | 'image/gif'; w: number; h: number; bytes: number }

type Item = { id: string; url: string; previewUrl: string; gifUrl?: string; gifMime?: string; gifBytes?: number; width: number; height: number; title?: string }
type Res = { available: boolean; items: Item[] }

export class NotAvailable extends Error { constructor() { super('not available') } }

const MAX_BYTES = 3 * 1024 * 1024

/** Server items → what the picker shows and sends (pure; tested). */
export function mapItems(r: Res): NetSticker[] {
  if (!r.available) throw new NotAvailable()
  const out: NetSticker[] = []
  for (const it of r.items ?? []) {
    const url = it.gifUrl ?? (/\.(gif|webp)(\?|$)/i.test(it.previewUrl) ? it.previewUrl : null)
    if (!url || !it.previewUrl) continue
    if ((it.gifBytes ?? 0) > MAX_BYTES) continue
    const mime = (it.gifMime === 'image/webp' || /\.webp(\?|$)/i.test(url)) ? 'image/webp' : 'image/gif'
    out.push({ id: it.id, thumb: it.previewUrl, thumbGif: it.previewUrl, url, mime, w: it.width || 200, h: it.height || 200, bytes: it.gifBytes ?? 0 })
  }
  return out
}

const get = async (path: string) => mapItems(await apiGet<Res>(path))
export type SearchKind = 'stickers' | 'gifs'
const base = (k: SearchKind) => (k === 'stickers' ? '/gifs/stickers' : '/gifs')

export const trendingStickers = (_offset = 0, limit = 30, kind: SearchKind = 'stickers') => get(`${base(kind)}/trending?limit=${limit}`)
export const searchStickers = (q: string, _offset = 0, limit = 30, kind: SearchKind = 'stickers') => get(`${base(kind)}/search?q=${encodeURIComponent(q)}&limit=${limit}`)

export async function downloadSticker(s: NetSticker): Promise<Uint8Array> {
  const r = await fetch(s.url)
  if (!r.ok) throw new Error(`download ${r.status}`)
  const b = new Uint8Array(await r.arrayBuffer())
  if (b.length > MAX_BYTES) throw new Error('too large')
  return b
}
