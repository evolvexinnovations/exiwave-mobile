import { findUrls } from './formatting'

/**
 * 6 Dec (owner mockup: Instagram reel preview with inline player): an instagram.com reel / post / tv link in a chat
 * shows an Instagram card and plays in a window over the chat (Instagram's own embed page). Only instagram.com
 * hosts are accepted, and the id is checked, so nothing else can be loaded through it. Pure (tested).
 */
export type InstagramCardInfo = { kind: 'reel' | 'post'; id: string; url: string; embed: string }

const RE = /^https?:\/\/(?:www\.|m\.)?instagram\.com\/(reels?|p|tv)\/([A-Za-z0-9_-]{5,40})\/?(?:[?#].*)?$/i

export function instagramOf(url: string): InstagramCardInfo | null {
  const m = RE.exec(url.trim())
  if (!m) return null
  const kind = m[1].toLowerCase().startsWith('reel') || m[1].toLowerCase() === 'tv' ? 'reel' : 'post'
  const path = kind === 'reel' ? 'reel' : 'p'
  return { kind, id: m[2], url: url.trim(), embed: `https://www.instagram.com/${path}/${m[2]}/embed/` }
}

export function instagramCardOf(body: { link?: { url: string } | null; text?: string | null; transferId?: string | null }): InstagramCardInfo | null {
  if (body.transferId) return null
  for (const u of [...(body.link?.url ? [body.link.url] : []), ...findUrls(body.text ?? '')]) {
    const hit = instagramOf(u)
    if (hit) return hit
  }
  return null
}
