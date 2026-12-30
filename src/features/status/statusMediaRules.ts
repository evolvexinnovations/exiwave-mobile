/**
 * Status media rules with no app dependencies (tested in test/r1123-editor.test.ts).
 *
 * A status' decrypted media is stored on the phone under the id "status_<transferId>" (model.ts). Those files are
 * never filed into the phone's gallery: viewing a status must not save it, nor ask "Allow ExiWave to modify this
 * photo?" (tester rows 73–75). Only the viewer's own "Save" (status viewer menu) puts a status in the gallery.
 */
export const STATUS_LOCAL_PREFIX = 'status_'

export function isStatusTransfer(transferId: string): boolean {
  return typeof transferId === 'string' && transferId.startsWith(STATUS_LOCAL_PREFIX)
}

/** Rejects after `ms` (a gallery read that never answers must not leave a spinner forever — row 70). */
export function withTimeout<T>(p: Promise<T>, ms: number, what = 'timeout'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(what)), ms)
    p.then((v) => { clearTimeout(timer); resolve(v) }, (e) => { clearTimeout(timer); reject(e) })
  })
}

/** What the status picker shows for a permission answer (Android 14 "Allow limited access" counts as granted). */
export type GalleryAccess = 'unknown' | 'all' | 'limited' | 'denied' | 'blocked' | 'error'
export function galleryAccess(p: { granted?: boolean; canAskAgain?: boolean; accessPrivileges?: string } | null | undefined, failed = false): GalleryAccess {
  if (failed) return 'error'
  if (!p) return 'unknown'
  if (p.granted || p.accessPrivileges === 'all' || p.accessPrivileges === 'limited') return p.accessPrivileges === 'limited' ? 'limited' : 'all'
  return p.canAskAgain === false ? 'blocked' : 'denied'
}

/**
 * Gallery paging state machine: every load carries a token; an answer for an older token (the person switched
 * Photo ↔ Video meanwhile) is dropped instead of blocking the new load — the 16 Nov picker kept a "busy" flag
 * that made the second list never load.
 */
export type PageState = { token: number; after?: string; more: boolean; loading: boolean }
export function startLoad(s: PageState, reset: boolean): PageState | null {
  if (!reset && (s.loading || !s.more)) return null
  return reset ? { token: s.token + 1, after: undefined, more: true, loading: true } : { ...s, loading: true }
}
export function finishLoad(s: PageState, token: number, r: { endCursor?: string; hasNextPage?: boolean } | null): PageState | null {
  if (token !== s.token) return null
  return r ? { token, after: r.endCursor, more: !!r.hasNextPage, loading: false } : { token, after: s.after, more: false, loading: false }
}
