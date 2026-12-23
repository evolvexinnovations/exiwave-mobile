/**
 * Pure: a readable file name for media that leaves ExiWave (gallery album copy, share sheet, "save").
 *
 * Attachments are stored on this phone as `<transferId>__<name>` so two files never clash; that internal
 * name used to be what the gallery / Files app showed ("8c1f…__photo_1731….jpg", or no extension at all
 * when the sender's name was missing). Outside the app a file is now called like WhatsApp does:
 *   ExiWave_IMG_20261116_154301.jpg · ExiWave_VID_… .mp4 · ExiWave_AUD_… .m4a · ExiWave_PTT_… (voice notes)
 * Documents keep the sender's own name (that IS the readable name), with the right extension added if missing.
 */

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif', 'image/avif': 'avif', 'image/bmp': 'bmp',
  'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv',
  'audio/mp4': 'm4a', 'audio/m4a': 'm4a', 'audio/x-m4a': 'm4a', 'audio/mpeg': 'mp3', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'application/zip': 'zip', 'text/csv': 'csv',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx'
}

/** The extension of a name ("a.JPG" → "jpg"), or '' when it has none. */
export function extOf(fileName: string | undefined | null): string {
  const n = (fileName ?? '').trim()
  const dot = n.lastIndexOf('.')
  if (dot <= 0 || dot === n.length - 1) return ''
  const e = n.slice(dot + 1).toLowerCase()
  return /^[a-z0-9]{1,5}$/.test(e) ? e : ''
}

/** The right extension for a file: from its type first, then its own name, then a safe default. */
export function extFor(mime: string | undefined | null, fileName?: string | null): string {
  const m = (mime ?? '').toLowerCase().split(';')[0].trim()
  if (MIME_EXT[m]) return MIME_EXT[m]
  const own = extOf(fileName)
  if (own) return own
  if (m.startsWith('image/')) return 'jpg'
  if (m.startsWith('video/')) return 'mp4'
  if (m.startsWith('audio/')) return 'm4a'
  return 'bin'
}

export type MediaClass = 'IMG' | 'VID' | 'AUD' | 'PTT' | 'DOC'
export function mediaClassOf(mime: string | undefined | null, fileName?: string | null): MediaClass {
  const m = (mime ?? '').toLowerCase()
  const e = extOf(fileName)
  if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif'].includes(e)) return 'IMG'
  if (m.startsWith('video/') || ['mp4', '3gp', 'mov', 'mkv', 'webm'].includes(e)) return 'VID'
  if ((fileName ?? '').startsWith('voice_')) return 'PTT'
  if (m.startsWith('audio/') || ['m4a', 'mp3', 'aac', 'ogg', 'wav', 'opus'].includes(e)) return 'AUD'
  return 'DOC'
}

const pad = (n: number) => String(n).padStart(2, '0')
/** 20261116_154301 in the phone's local time. */
export function stamp(d: Date): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

/** Names this app makes up when sending (not chosen by a person): never shown as the "real" name. */
const GENERATED = /^(photo|video|voice|videonote|sticker|gif|file|message)_[\w.-]*$/i

/**
 * The name a file gets outside ExiWave. `when` = the message time (or now). `seq` (optional) keeps several
 * files from the same second apart: ExiWave_IMG_20261116_154301_2.jpg.
 */
export function readableMediaName(mime: string | undefined | null, fileName: string | undefined | null, when: Date, seq = 0): string {
  const cls = mediaClassOf(mime, fileName)
  const ext = extFor(mime, fileName)
  const suffix = seq > 0 ? `_${seq + 1}` : ''
  if (cls === 'DOC') {
    const own = (fileName ?? '').trim()
    if (own && !GENERATED.test(own)) {
      const clean = [...own].map((c) => (c.charCodeAt(0) < 32 ? '_' : c)).join('').replace(/[\\/:*?"<>|]/g, '_').slice(-100)
      const base = extOf(clean) ? clean.slice(0, clean.lastIndexOf('.')) : clean
      return `${base}${suffix}.${extOf(clean) || ext}`
    }
  }
  return `ExiWave_${cls}_${stamp(when)}${suffix}.${ext}`
}

/**
 * TC-347 (1 Dec): what the file really is, from its first bytes (file signature) — the type the sender's app
 * declared can be wrong (a PNG declared as JPEG). Images, plus a few common containers; null = can't tell.
 */
export function sniffMime(head: Uint8Array | null | undefined): string | null {
  const b = head ?? new Uint8Array(0)
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x)
  const str = (i: number, t: string) => [...t].every((c, k) => b[i + k] === c.charCodeAt(0))
  if (b.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (b.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (b.length >= 6 && (str(0, 'GIF87a') || str(0, 'GIF89a'))) return 'image/gif'
  if (b.length >= 12 && str(0, 'RIFF') && str(8, 'WEBP')) return 'image/webp'
  if (b.length >= 2 && str(0, 'BM') && b.length >= 14) return 'image/bmp'
  if (b.length >= 5 && str(0, '%PDF-')) return 'application/pdf'
  if (b.length >= 12 && str(4, 'ftyp')) {
    const brand = String.fromCharCode(b[8], b[9], b[10], b[11]).toLowerCase()
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis'].includes(brand)) return 'image/heic'
    if (['mif1', 'msf1'].includes(brand)) return 'image/heif'
    if (['avif', 'avis'].includes(brand)) return 'image/avif'
    if (brand.startsWith('3gp')) return 'video/3gpp'
    if (brand === 'qt  ') return 'video/quicktime'
    if (brand === 'm4a ') return 'audio/mp4'
    return 'video/mp4'
  }
  return null
}

/**
 * The type to save a file as: the signature wins when it clearly identifies an image (or the declared type is
 * missing / generic); otherwise the declared type stays (never guess from the name alone).
 */
export function trustedMime(declared: string | null | undefined, sniffed: string | null | undefined): string {
  const d = (declared ?? '').toLowerCase().split(';')[0].trim()
  if (!sniffed) return d || 'application/octet-stream'
  if (!d || d === 'application/octet-stream') return sniffed
  if (sniffed.startsWith('image/') && d !== sniffed && !(d === 'image/jpg' && sniffed === 'image/jpeg')) return sniffed
  return d
}

