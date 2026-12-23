import { maybeSaveToGallery } from './gallery'
import { File, Directory, Paths } from 'expo-file-system'

/**
 * Permanent on-device media store — WhatsApp-style "your data lives on your device". Every attachment
 * (image, video, document, voice) is written here once (on send, and on first receive) and thereafter
 * loaded straight from disk: no re-download, works offline, and survives the server relay's short TTL
 * (the relay only ever holds an encrypted copy transiently for delivery). Files live under the app's
 * private document directory, so they are sandboxed to ExiWave and removed when the app is uninstalled.
 */
const DIR_NAME = 'exiwave-media'

function mediaDir(): Directory {
  const d = new Directory(Paths.document, DIR_NAME)
  try { if (!d.exists) d.create({ intermediates: true }) } catch { /* already exists / race */ }
  return d
}

function safeName(transferId: string, fileName?: string): string {
  const base = (fileName || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
  return `${transferId}__${base}`
}

export function localFile(transferId: string, fileName?: string): File {
  return new File(mediaDir(), safeName(transferId, fileName))
}

/** The file:// URI for a stored attachment, or null if it isn't on disk yet. */
export function localUriIfExists(transferId: string, fileName?: string): string | null {
  try { const f = localFile(transferId, fileName); return f.exists ? f.uri : null } catch { return null }
}

/** Write bytes to the permanent store (idempotent) and return the file:// URI. */
export function saveLocal(transferId: string, bytes: Uint8Array, fileName?: string, mime?: string): string {
  const f = localFile(transferId, fileName)
  try { if (f.exists) { void maybeSaveToGallery(transferId, f.uri, fileName, mime); return f.uri } } catch { /* fall through and (re)create */ }
  try { f.create() } catch { /* may already exist */ }
  f.write(bytes)
  void maybeSaveToGallery(transferId, f.uri, fileName, mime) // gallery album copy (if enabled)
  return f.uri
}

/** 21 Dec: keep a copy of a file that is already on disk (large attachments: copied, never read into memory). */
export async function saveLocalFromFile(transferId: string, src: File, fileName?: string, mime?: string): Promise<string> {
  const f = localFile(transferId, fileName)
  try { if (f.exists) { void maybeSaveToGallery(transferId, f.uri, fileName, mime); return f.uri } } catch { /* fall through */ }
  await src.copy(f, { overwrite: true }) // finished before the caller removes its temp file
  void maybeSaveToGallery(transferId, f.uri, fileName, mime)
  return f.uri
}

/** Remove a stored attachment (local delete only — never touches the relay or other participants). */
export function deleteLocal(transferId: string, fileName?: string): void {
  try { const f = localFile(transferId, fileName); if (f.exists) f.delete() } catch { /* ignore */ }
}

/** Total bytes currently held in the local media store (for Settings → storage usage). */
export function localStoreBytes(): number {
  try {
    let total = 0
    for (const item of mediaDir().list()) if (item instanceof File) total += item.size ?? 0
    return total
  } catch { return 0 }
}

// ---- backup support: address stored files by their store name (the same name on every device) ----

/** The store filename for an attachment — stable across devices, so a backup can restore it by name. */
export function mediaStoreName(transferId: string, fileName?: string): string { return safeName(transferId, fileName) }

export function localMediaExists(name: string): boolean {
  try { return new File(mediaDir(), name).exists } catch { return false }
}

export async function readLocalMedia(name: string): Promise<Uint8Array | null> {
  try { const f = new File(mediaDir(), name); return f.exists ? await f.bytes() : null } catch { return null }
}

export function writeLocalMedia(name: string, bytes: Uint8Array): void {
  const f = new File(mediaDir(), name)
  try { if (f.exists) return } catch { /* fall through */ }
  try { f.create() } catch { /* may exist */ }
  f.write(bytes)
}


/** Chat transfer: stored media files, newest first. */
export function listLocalMedia(): { name: string; size: number; modified: number }[] {
  try {
    return mediaDir().list().filter((x): x is File => x instanceof File)
      .map((f) => ({ name: f.name, size: f.size ?? 0, modified: f.modificationTime ?? 0 }))
      .sort((a, b) => b.modified - a.modified)
  } catch { return [] }
}
