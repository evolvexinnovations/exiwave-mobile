/**
 * 5 Dec (owner mockup "Select Photos / Select Videos"): the status gallery opens straight on the phone's photos
 * (Photo) or videos (Video) — never both — with All / Recent / Screenshots / Albums, tick several, then Next.
 * Pure (tested in test/status-gallery-1205.test.ts).
 */
export type GalleryFilter = 'all' | 'recent' | 'screenshots'
export const RECENT_DAYS = 30
export const MAX_STATUS_PICK = 10

/** What to ask the phone's media library for. `null` = nothing to show (no Screenshots folder on this phone). */
export function galleryQuery(mode: 'image' | 'video', filter: GalleryFilter, now: number, screenshotsAlbumId: string | null, albumId: string | null):
  { mediaType: 'photo' | 'video'; album?: string; createdAfter?: number } | null {
  const mediaType = mode === 'video' ? 'video' : 'photo'
  if (albumId) return { mediaType, album: albumId }
  if (filter === 'recent') return { mediaType, createdAfter: now - RECENT_DAYS * 24 * 3600 * 1000 }
  if (filter === 'screenshots') return screenshotsAlbumId ? { mediaType, album: screenshotsAlbumId } : null
  return { mediaType }
}

/** The phone's screenshots folder ("Screenshots", "Screenshot", "Screen captures"…), if any. */
export function screenshotsAlbum(albums: readonly { id: string; title: string }[]): string | null {
  const hit = albums.find((a) => /screen\s*shots?|screen\s*captures?/i.test(a.title))
  return hit ? hit.id : null
}

/** Tick / untick; at most `max` (a tick past the limit does nothing). */
export function toggleSelected<T extends { id: string }>(sel: readonly T[], item: T, max = MAX_STATUS_PICK): T[] {
  if (sel.some((x) => x.id === item.id)) return sel.filter((x) => x.id !== item.id)
  return sel.length >= max ? [...sel] : [...sel, item]
}

/** Cache key for the first page shown at once next time (no loading screen). */
export function galleryCacheKey(mode: 'image' | 'video', filter: GalleryFilter, albumId: string | null): string {
  return `${mode}|${albumId ? 'album:' + albumId : filter}`
}
