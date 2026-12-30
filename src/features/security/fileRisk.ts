/**
 * Unsafe-file warning before a received file is opened (EXI-SIP, 4 Dec pm). Judged on this phone from the
 * file's name and type — the file itself is end-to-end encrypted and never scanned on the server.
 *  - APP_FILE: installs or runs a program (.apk, .exe…)
 *  - DISGUISED: the name pretends to be something else (invoice.pdf.apk, a hidden right-to-left character,
 *    or "photo.jpg" whose real type is an Android app)
 *  - MACROS: an Office file that can run macros (.docm, .xlsm…)
 */
export type FileRiskKind = 'APP_FILE' | 'DISGUISED' | 'MACROS'
export type FileRisk = { kind: FileRiskKind; ext: string }

/** Same list as sending (sipModel.isExecutableFile), so what can't be sent is also warned about when received. */
const PROGRAM = /\.(apk|xapk|apks|aab|exe|msi|bat|cmd|scr|com|ps1|vbs|jar|dmg|pkg|sh)$/i
const LOOKS_SAFE = /\.(pdf|docx?|xlsx?|pptx?|txt|jpe?g|png|gif|webp|heic|mp4|mov|mp3|m4a|zip|csv)$/i
const MACRO = /\.(docm|dotm|xlsm|xltm|xlam|pptm|potm|ppsm)$/i
const PROGRAM_MIME = /^(application\/(vnd\.android\.package-archive|x-msdownload|x-msdos-program|x-msi|java-archive|x-sh|x-bat|x-apple-diskimage))$/i
/** Characters that flip or hide text, used to make "gpj.exe" display as "exe.jpg". */
const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/

const extOf = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? '').toLowerCase()

export function fileRisk(fileName: string | null | undefined, mime?: string | null): FileRisk | null {
  const name = (fileName ?? '').trim()
  const ext = extOf(name)
  if (BIDI.test(name)) return { kind: 'DISGUISED', ext: ext ? '.' + ext : '?' }
  if (PROGRAM.test(name)) {
    const inner = name.replace(PROGRAM, '')
    return LOOKS_SAFE.test(inner) ? { kind: 'DISGUISED', ext: '.' + ext } : { kind: 'APP_FILE', ext: '.' + ext }
  }
  if (mime && PROGRAM_MIME.test(mime.trim())) return { kind: name && LOOKS_SAFE.test(name) ? 'DISGUISED' : 'APP_FILE', ext: mime.includes('android') ? '.apk' : ext ? '.' + ext : '?' }
  if (MACRO.test(name)) return { kind: 'MACROS', ext: '.' + ext }
  return null
}
