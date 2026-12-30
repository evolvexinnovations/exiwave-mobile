import { File, Directory, Paths, FileMode } from 'expo-file-system'
import { readableMediaName, sniffMime, trustedMime } from './readableName'

/**
 * A copy of a stored attachment under its readable name (ExiWave_IMG_20261116_154301.jpg), in the cache,
 * for handing to the gallery or the share sheet. The stored copy keeps its internal name. Falls back to the
 * original uri if the copy can't be made (never throws). `key` keeps copies of different files apart.
 */
export async function namedCopy(uri: string, key: string, fileName: string | undefined, mime: string | undefined, when: Date = new Date()): Promise<{ uri: string; cleanup: () => void }> {
  const keep = { uri, cleanup: () => {} }
  try {
    if (!uri.startsWith('file://')) return keep
    const dir = new Directory(Paths.cache, 'exiwave-named', key.replace(/[^a-zA-Z0-9_-]/g, '_').slice(-64) || 'x')
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
    // TC-347: the extension follows what the file really is (its first bytes), not only the declared type.
    const real = trustedMime(mime, sniffMime(headOf(uri)))
    const dest = new File(dir, readableMediaName(real, fileName, when))
    await new File(uri).copy(dest, { overwrite: true })
    return { uri: dest.uri, cleanup: () => { try { if (dir.exists) dir.delete() } catch { /* cache; the OS clears it too */ } } }
  } catch { return keep }
}

/** The first bytes of a file (its signature), or null. */
function headOf(uri: string): Uint8Array | null {
  try {
    // Read-only: the stored attachment is never opened for writing (the default mode is read-write).
    const h = new File(uri).open(FileMode.ReadOnly)
    try { return h.readBytes(32) } finally { h.close() }
  } catch { return null }
}
