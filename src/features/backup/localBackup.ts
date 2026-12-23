import * as FS from 'expo-file-system/legacy'
import { encodeBase64, decodeBase64 } from 'tweetnacl-util'
import { tNow } from '../../core/i18n'
import { UserFacingError } from '../../shared/errors'
import { bk15Now } from '../../core/i18n/extra/backup1215'

/**
 * Local backup — WhatsApp's "nightly copy on the phone". The user picks a folder once (Android's
 * Storage Access Framework, e.g. Downloads/ExiWave); we write an encrypted manifest file there per
 * day (keeping the last KEEP), plus encrypted media in an ExiWave-media subfolder. Because the folder
 * is outside the app sandbox it survives uninstall/reinstall, and it can be copied to a new phone.
 * Files use the same encrypted format as cloud backups, so one password/recovery key unlocks both.
 */
const SAF = FS.StorageAccessFramework
const PREFIX = 'ExiWave-backup-'
const EXT = '.exiwb'
const MEDIA_DIR = 'ExiWave-media'
export const KEEP = 7

export function isLocalBackupSupported(): boolean { return !!SAF && typeof SAF.requestDirectoryPermissionsAsync === 'function' }

/**
 * 15 Dec (phone): a folder picked under the picker's "Downloads" section (content://com.android.providers.downloads…)
 * isn't writable - Android refused with "Location … isn't writable". The picker now opens in Internal storage, and
 * a folder that can't be written is refused straight away with a clear message.
 */
export function folderNotWritableMessage(): string { return bk15Now('bk15.folderNotWritable') }
export function isNotWritableError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e ?? '')
  return /isn't writable|not writable|EACCES|Permission denied|createSAFFileAsync/i.test(m)
}

/** Ask the user to choose (and grant) the folder. Returns the persisted folder URI, or null if cancelled. */
export async function pickLocalBackupFolder(): Promise<string | null> {
  let start: string | null = null
  try { start = SAF.getUriForDirectoryInRoot('ExiWave') } catch { /* older Android: picker's own default */ }
  const p = await SAF.requestDirectoryPermissionsAsync(start)
  if (!p.granted) return null
  // Prove we can write here before accepting it (a test file, deleted right away).
  try {
    const probe = await SAF.createFileAsync(p.directoryUri, '.exiwave-write-test', 'application/octet-stream')
    await FS.writeAsStringAsync(probe, 'ok')
    await SAF.deleteAsync(probe, { idempotent: true }).catch(() => {})
  } catch {
    throw new UserFacingError(folderNotWritableMessage())
  }
  return p.directoryUri
}

function displayName(uri: string): string {
  const tail = uri.split('/').pop() ?? uri
  const decoded = decodeURIComponent(tail)
  const i = Math.max(decoded.lastIndexOf('/'), decoded.lastIndexOf(':'))
  return i >= 0 ? decoded.slice(i + 1) : decoded
}

async function listNamed(dirUri: string): Promise<{ uri: string; name: string }[]> {
  try { return (await SAF.readDirectoryAsync(dirUri)).map((uri) => ({ uri, name: displayName(uri) })) } catch { return [] }
}

async function ensureMediaDir(dirUri: string): Promise<string> {
  const existing = (await listNamed(dirUri)).find((e) => e.name === MEDIA_DIR)
  if (existing) return existing.uri
  return SAF.makeDirectoryAsync(dirUri, MEDIA_DIR)
}

async function writeBytes(parentUri: string, name: string, bytes: Uint8Array): Promise<string> {
  const uri = await SAF.createFileAsync(parentUri, name, 'application/octet-stream')
  await FS.writeAsStringAsync(uri, encodeBase64(bytes), { encoding: FS.EncodingType.Base64 })
  return uri
}

async function readBytes(uri: string): Promise<Uint8Array> {
  return decodeBase64(await FS.readAsStringAsync(uri, { encoding: FS.EncodingType.Base64 }))
}

/** Write today's encrypted manifest (+ any media not yet copied) into the folder; prune to KEEP days. */
export async function writeLocalBackup(
  dirUri: string, manifestBytes: Uint8Array,
  media: { id: string; read: () => Promise<Uint8Array | null> }[],
  onProgress?: (done: number, total: number) => void
): Promise<{ file: string; mediaWritten: number }> {
  const today = new Date().toISOString().slice(0, 10)
  const name = `${PREFIX}${today}${EXT}`
  // Replace today's file rather than letting SAF create "name (1)".
  for (const e of await listNamed(dirUri)) if (e.name === name) { try { await FS.deleteAsync(e.uri, { idempotent: true }) } catch { /* ignore */ } }
  const file = await writeBytes(dirUri, name, manifestBytes)

  const mediaDir = await ensureMediaDir(dirUri)
  const have = new Set((await listNamed(mediaDir)).map((e) => e.name))
  let done = 0, written = 0
  for (const m of media) {
    if (!have.has(m.id)) {
      const bytes = await m.read()
      if (bytes) { await writeBytes(mediaDir, m.id, bytes); written++ }
    }
    done++
    onProgress?.(done, media.length)
  }

  // Keep only the newest KEEP daily files.
  const manifests = (await listNamed(dirUri)).filter((e) => e.name.startsWith(PREFIX) && e.name.endsWith(EXT)).sort((a, b) => b.name.localeCompare(a.name))
  for (const old of manifests.slice(KEEP)) { try { await FS.deleteAsync(old.uri, { idempotent: true }) } catch { /* ignore */ } }
  return { file, mediaWritten: written }
}

/** What's in the folder, for the settings/restore UI. */
export async function localBackupInfo(dirUri: string): Promise<{ latest: string | null; count: number; mediaCount: number }> {
  const manifests = (await listNamed(dirUri)).filter((e) => e.name.startsWith(PREFIX) && e.name.endsWith(EXT)).sort((a, b) => b.name.localeCompare(a.name))
  const mediaDir = (await listNamed(dirUri)).find((e) => e.name === MEDIA_DIR)
  const mediaCount = mediaDir ? (await listNamed(mediaDir.uri)).length : 0
  const latest = manifests[0] ? manifests[0].name.slice(PREFIX.length, -EXT.length) : null
  return { latest, count: manifests.length, mediaCount }
}

/** A restore source backed by the folder: newest manifest + media by store name. */
export function localSource(dirUri: string): { manifest: () => Promise<Uint8Array>; media: (id: string) => Promise<Uint8Array> } {
  return {
    async manifest() {
      const manifests = (await listNamed(dirUri)).filter((e) => e.name.startsWith(PREFIX) && e.name.endsWith(EXT)).sort((a, b) => b.name.localeCompare(a.name))
      if (!manifests[0]) throw new UserFacingError(tNow('backup.err.noLocalBackup'))
      return readBytes(manifests[0].uri)
    },
    async media(id) {
      const mediaDir = (await listNamed(dirUri)).find((e) => e.name === MEDIA_DIR)
      const f = mediaDir ? (await listNamed(mediaDir.uri)).find((e) => e.name === id) : undefined
      if (!f) throw new UserFacingError(tNow('backup.err.mediaNotInLocal'))
      return readBytes(f.uri)
    }
  }
}
