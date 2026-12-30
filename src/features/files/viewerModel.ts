// Pure (no React Native): how a received document is opened.

const BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
  rtf: 'application/rtf',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  zip: 'application/zip',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav'
}

/** The type to hand the viewer: the sender's type when it is specific, else from the file name. */
export function viewerMimeType(mime: string | null | undefined, fileName: string | null | undefined): string {
  const given = (mime ?? '').trim().toLowerCase()
  if (given && given !== 'application/octet-stream' && /^[a-z]+\/[a-z0-9.+-]+$/.test(given)) return given
  const ext = (fileName ?? '').toLowerCase().split('.').pop() ?? ''
  return BY_EXTENSION[ext] ?? (given || 'application/octet-stream')
}

/**
 * Android opens the file straight in a viewer app (like WhatsApp's "Open with"); the share sheet is
 * only the fallback when no app on the phone can show it. iOS keeps the share sheet (it previews).
 */
export function openPlan(platform: string): 'view-intent' | 'share-sheet' {
  return platform === 'android' ? 'view-intent' : 'share-sheet'
}

/** FLAG_GRANT_READ_URI_PERMISSION: lets the viewer app read our private file through the content URI. */
export const GRANT_READ_URI = 1
