import type { MessageBody } from '../../core/crypto/envelope'

/**
 * Link previews, built on the SENDER's phone (as WhatsApp does) so the receiver never contacts the
 * linked site just by getting the message. Only the title, description and site name travel inside
 * the encrypted message; no images are fetched from third parties on the receiving side.
 */
export type LinkMeta = NonNullable<MessageBody['link']>

const decode = (s: string) => s
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/\s+/g, ' ').trim()

function metaContent(html: string, names: string[]): string | undefined {
  for (const n of names) {
    const a = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*content=["']([^"']*)["']`, 'i').exec(html)
    if (a?.[1]) return decode(a[1])
    const b = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${n}["']`, 'i').exec(html)
    if (b?.[1]) return decode(b[1])
  }
  return undefined
}

/** Pure: pull a preview out of a page's HTML. */
export function parseLinkMeta(html: string, url: string): LinkMeta | null {
  const head = html.slice(0, 200_000)
  const title = metaContent(head, ['og:title', 'twitter:title']) ?? (/<title[^>]*>([^<]{1,300})<\/title>/i.exec(head)?.[1] ? decode(/<title[^>]*>([^<]{1,300})<\/title>/i.exec(head)![1]) : undefined)
  const description = metaContent(head, ['og:description', 'twitter:description', 'description'])
  let site = metaContent(head, ['og:site_name'])
  if (!site) { try { site = new URL(url).hostname.replace(/^www\./, '') } catch { site = undefined } }
  if (!title && !description) return null
  const image = absoluteImage(metaContent(head, ['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src']), url)
  return { url, ...(title ? { title: title.slice(0, 160) } : {}), ...(description ? { description: description.slice(0, 240) } : {}), ...(site ? { site: site.slice(0, 60) } : {}), ...(image ? { image } : {}) }
}

/** Pure: the page's picture as an absolute https address (relative ones resolved against the page), or undefined. */
export function absoluteImage(src: string | undefined, pageUrl: string): string | undefined {
  if (!src) return undefined
  try {
    const u = new URL(src.trim(), pageUrl)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined
    if (u.protocol === 'http:') u.protocol = 'https:'
    const s = u.toString()
    return s.length <= 600 ? s : undefined
  } catch { return undefined }
}

/** Pure: a thumbnail the receiver may draw — only a small inline JPEG/PNG/WebP made by the sender. */
export function safeThumb(thumb: unknown): string | null {
  if (typeof thumb !== 'string' || thumb.length > MAX_THUMB_CHARS + 32) return null
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(thumb) ? thumb : null
}

/** About 12 KB of picture — small enough to ride inside the encrypted message (64 KB limit) with plenty to spare. */
export const MAX_THUMB_CHARS = 16_000

/** Pure: the preview to send with this text — none when the text is long enough that the picture could push it over the limit. */
export function linkForSend(meta: LinkMeta | null | undefined, textBytes: number): LinkMeta | undefined {
  if (!meta) return undefined
  if (meta.thumb && textBytes > 28_000) { const { thumb: _drop, ...rest } = meta; return rest }
  return meta
}

const cache = new Map<string, LinkMeta | null>()

/** Makes the card's small picture (set by linkThumb.ts on the phone; absent in tests). */
let thumbMaker: ((imageUrl: string) => Promise<string | null>) | null = null
export function setLinkThumbMaker(f: typeof thumbMaker) { thumbMaker = f }

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, () => { clearTimeout(t); resolve(null) })
  })
}

/**
 * 22 Dec (owner: "link preview is not working"): a link sent before its preview had loaded went out bare.
 * Sending now waits for the preview (cached when it was already fetched while typing), up to `ms`.
 */
export async function previewForSend(url: string, ms = 3500): Promise<LinkMeta | null> {
  return withTimeout(fetchLinkPreview(url), ms)
}

/** Fetch a preview (4 s budget, cached per URL). Never throws: no preview is a fine outcome. */
export async function fetchLinkPreview(url: string): Promise<LinkMeta | null> {
  if (!/^https?:\/\//i.test(url)) return null
  if (cache.has(url)) return cache.get(url) ?? null
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 4000)
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) ExiWaveLinkPreview' } })
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !type.includes('html')) { cache.set(url, null); return null }
    const meta = parseLinkMeta(await res.text(), url)
    // 22 Dec: a small picture for the card, made here so the receiver never visits the site.
    if (meta?.image && thumbMaker) {
      const thumb = await withTimeout(thumbMaker(meta.image), 5000).catch(() => null)
      if (thumb && thumb.length <= MAX_THUMB_CHARS) meta.thumb = thumb
    }
    cache.set(url, meta)
    return meta
  } catch { return null } finally { clearTimeout(timer) }
}
