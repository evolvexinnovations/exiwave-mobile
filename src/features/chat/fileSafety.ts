import { tNow, fill } from '../../core/i18n'

/**
 * File safety: ExiWave never sends, saves or opens installable / executable content — APKs above
 * all (the #1 Android malware vector in chat apps), plus desktop executables and scripts. Checked
 * three ways so a renamed file can't slip through: extension, MIME type, and the file's own magic
 * bytes (APK = ZIP containing classes.dex/AndroidManifest; EXE = "MZ"; ELF; DEX).
 */
export const BLOCKED_EXTENSIONS = new Set([
  'apk', 'apks', 'xapk', 'aab', 'apkm', 'dex', 'odex',
  'exe', 'msi', 'msix', 'bat', 'cmd', 'com', 'scr', 'pif', 'cpl', 'dll', 'sys', 'drv',
  'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta', 'reg', 'lnk', 'inf',
  'jar', 'jnlp', 'class', 'sh', 'bash', 'zsh', 'run', 'bin', 'elf', 'so',
  'dmg', 'pkg', 'app', 'command', 'deb', 'rpm', 'appimage', 'iso', 'img', 'vhd', 'vhdx',
  'py', 'pyc', 'rb', 'pl', 'php', 'phar', 'ipa'
])

export const BLOCKED_MIME = new Set([
  'application/vnd.android.package-archive', 'application/x-msdownload', 'application/x-msdos-program',
  'application/x-executable', 'application/x-elf', 'application/x-sh', 'application/x-shellscript',
  'application/java-archive', 'application/x-java-archive', 'application/x-dosexec', 'application/x-ms-installer',
  'application/vnd.microsoft.portable-executable', 'application/x-apple-diskimage', 'application/vnd.debian.binary-package',
  'application/x-rpm', 'application/x-iso9660-image', 'text/javascript', 'application/javascript', 'application/x-bat'
])

export function extensionOf(fileName?: string | null): string {
  const n = (fileName ?? '').toLowerCase().trim()
  // Double extensions like "photo.jpg.apk" → last one wins (that's what Android acts on).
  const i = n.lastIndexOf('.')
  return i === -1 ? '' : n.slice(i + 1)
}

function ascii(bytes: Uint8Array, start: number, len: number): string {
  let s = ''
  for (let i = start; i < Math.min(bytes.length, start + len); i++) s += String.fromCharCode(bytes[i])
  return s
}

/** Content sniffing on the first bytes (and, for ZIPs, the first local-file-header names). */
export function sniffDangerous(bytes?: Uint8Array | null): string | null {
  if (!bytes || bytes.length < 4) return null
  const b0 = bytes[0], b1 = bytes[1]
  if (b0 === 0x4d && b1 === 0x5a) return tNow('file.kind.exe')
  if (b0 === 0x7f && ascii(bytes, 1, 3) === 'ELF') return tNow('file.kind.elf')
  if (ascii(bytes, 0, 4) === 'dex\n') return tNow('file.kind.dex')
  if (ascii(bytes, 0, 2) === '#!') return tNow('file.kind.script')
  if (b0 === 0x50 && b1 === 0x4b) {
    // ZIP: walk the first few local file headers looking for APK/JAR tell-tales.
    let off = 0, hops = 0
    while (off + 30 <= bytes.length && hops++ < 12 && ascii(bytes, off, 2) === 'PK') {
      const nameLen = bytes[off + 26] | (bytes[off + 27] << 8)
      const extraLen = bytes[off + 28] | (bytes[off + 29] << 8)
      const compSize = bytes[off + 18] | (bytes[off + 19] << 8) | (bytes[off + 20] << 16) | (bytes[off + 21] << 24)
      const name = ascii(bytes, off + 30, nameLen)
      if (name === 'AndroidManifest.xml' || name === 'classes.dex' || name.startsWith('META-INF/') && name.endsWith('.RSA') || name === 'resources.arsc') return tNow('file.kind.apk')
      if (name === 'META-INF/MANIFEST.MF' && hops === 1) return tNow('file.kind.jar')
      if (compSize <= 0) break // streamed zip (sizes in data descriptor) — can't walk further
      off += 30 + nameLen + extraLen + compSize
    }
  }
  return null
}

/** Why a file is blocked, or null if it's fine to send/open. */
export function blockedReason(fileName?: string | null, mime?: string | null, bytes?: Uint8Array | null): string | null {
  const ext = extensionOf(fileName)
  if (BLOCKED_EXTENSIONS.has(ext)) return fill(tNow('file.blockedExt'), { ext })
  if (mime && BLOCKED_MIME.has(mime.toLowerCase())) return tNow('file.blockedType')
  const sniff = sniffDangerous(bytes)
  if (sniff) return fill(tNow('file.blockedLooksLike'), { kind: sniff })
  return null
}
