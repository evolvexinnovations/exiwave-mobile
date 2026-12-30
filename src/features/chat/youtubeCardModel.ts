import { youtubeVideoId } from '../security/youtubeLink'
import { findUrls } from './formatting'

/**
 * 5 Dec (owner mockup): a YouTube link in a chat shows a YouTube card — thumbnail with a play button, the title,
 * "youtube.com" — and plays in a window over the chat. The video is the first YouTube link of the message
 * (its preview link first, else its text). Pure (tested in test/owner-1205b.test.ts).
 */
export type YouTubeCardInfo = { videoId: string; url: string; title: string | null; thumb: string }
export function youtubeCardOf(body: { link?: { url: string; title?: string } | null; text?: string | null; transferId?: string | null }): YouTubeCardInfo | null {
  if (body.transferId) return null
  const candidates = [...(body.link?.url ? [body.link.url] : []), ...findUrls(body.text ?? '')]
  for (const url of candidates) {
    const id = youtubeVideoId(url)
    if (id) {
      const title = body.link?.url && youtubeVideoId(body.link.url) === id ? (body.link.title?.trim() || null) : null
      return { videoId: id, url, title, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }
    }
  }
  return null
}
