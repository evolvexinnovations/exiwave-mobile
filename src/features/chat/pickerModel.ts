/**
 * Pure rules for the GIF / Stickers / Favourites sections of the emoji panel (TC-119, 30 Nov).
 *
 * - Every request carries a number; only the answer to the LATEST request may change the grid. Switching
 *   GIFs → Stickers while GIFs are still loading no longer drops GIFs into the stickers grid (or the
 *   other way round), and a late answer can't switch the spinner off for the newer request.
 * - Results are kept for a few minutes per section + search, so switching back and forth doesn't ask
 *   the server again each time.
 * - The server returns one page (it ignores offsets), so there is no "load more" that would repeat the
 *   same request at the end of the list.
 */
export type PickerSection = 'gifs' | 'stickers' | 'saved'
export type PickerKind = 'gifs' | 'stickers'

/** -1 = online stickers, -2 = GIFs, -3 = my stickers (favourites), 0.. = a built-in pack. */
export function packForSection(section: PickerSection, web: boolean): number {
  return section === 'gifs' ? -2 : section === 'saved' ? -3 : web ? -1 : 0
}

export function kindOfPack(pack: number): PickerKind | null {
  return pack === -2 ? 'gifs' : pack === -1 ? 'stickers' : null
}

/** Only the newest request's answer counts. */
export function isCurrent(requestSeq: number, latestSeq: number): boolean {
  return requestSeq === latestSeq
}

export const PICKER_CACHE_MS = 5 * 60_000
const MAX_ENTRIES = 30

export function cacheKey(kind: PickerKind, term: string): string {
  return `${kind}:${term.trim().toLowerCase()}`
}

/** A tiny time-limited cache (per app run). */
export class PickerCache<T> {
  private map = new Map<string, { at: number; value: T }>()
  get(key: string, now: number): T | undefined {
    const e = this.map.get(key)
    if (!e) return undefined
    if (now - e.at > PICKER_CACHE_MS) { this.map.delete(key); return undefined }
    return e.value
  }
  set(key: string, value: T, now: number): void {
    this.map.delete(key)
    this.map.set(key, { at: now, value })
    while (this.map.size > MAX_ENTRIES) { const oldest = this.map.keys().next().value; if (oldest === undefined) break; this.map.delete(oldest) }
  }
  get size(): number { return this.map.size }
}

/** What the failed state says: offline, the server has no GIF provider, or a general "couldn't load". Never raw error text. */
export function failureText(offline: boolean, notAvailable: boolean): 'offline' | 'unavailable' | 'retry' {
  if (offline) return 'offline'
  if (notAvailable) return 'unavailable'
  return 'retry'
}
