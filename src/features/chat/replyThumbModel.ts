/**
 * 6 Dec (owner list: "reply previews with thumbnails"): what the reply quote in a bubble shows on its right —
 * the photo / the video's first frame (MediaThumb, which loads it), or an icon for a voice note, file, location
 * or contact. A view-once photo or video is never shown (only an icon). Pure (tested in test/owner-1206.test.ts).
 */
export type ReplyThumb = { kind: 'media'; video: boolean } | { kind: 'icon'; icon: 'mic' | 'document' | 'location' | 'person' | 'image' | 'videocam' } | null

export function replyThumbOf(target: { body: { transferId?: string; mimeType?: string; viewOnce?: boolean; location?: unknown; contact?: unknown } } | undefined): ReplyThumb {
  if (!target) return null
  const b = target.body
  if (b.location) return { kind: 'icon', icon: 'location' }
  if (b.contact) return { kind: 'icon', icon: 'person' }
  if (!b.transferId) return null
  const mime = b.mimeType ?? ''
  const visual = mime.startsWith('image/') || mime.startsWith('video/')
  if (visual && b.viewOnce) return { kind: 'icon', icon: mime.startsWith('video/') ? 'videocam' : 'image' }
  if (visual) return { kind: 'media', video: mime.startsWith('video/') }
  if (mime.startsWith('audio/')) return { kind: 'icon', icon: 'mic' }
  return { kind: 'icon', icon: 'document' }
}
