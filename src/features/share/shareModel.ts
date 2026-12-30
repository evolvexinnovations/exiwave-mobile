/**
 * "Share to ExiWave" (tester row 58) — the RN-free part: turning what the native side hands over
 * (modules/exi-calls ShareIntent.kt → takeSharedItems) into a clean share, and a tiny pending-share inbox the
 * "Share to…" screen (app/share.tsx) reads. Tested in test/r1116-misc.test.ts.
 */
export type SharedFile = { uri: string; name: string; mime: string; size: number }
/** `connect`: shared to the "ExiConnect" entry of the share sheet → pick a business (tester row 58). */
export type ShareTarget = 'chat' | 'connect'
export type IncomingShare = { files: SharedFile[]; text: string | null; skipped: number; target?: ShareTarget }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Validates the native result; null when there's nothing to share (no files, no text, nothing skipped). */
export function normalizeShare(raw: unknown): IncomingShare | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const seen = new Set<string>()
  const files: SharedFile[] = []
  for (const f of Array.isArray(r.files) ? r.files : []) {
    if (!f || typeof f !== 'object') continue
    const o = f as Record<string, unknown>
    const uri = str(o.uri)
    if (!uri.startsWith('file://') || seen.has(uri)) continue
    seen.add(uri)
    const size = Number(o.size)
    files.push({ uri, name: str(o.name).trim() || uri.slice(uri.lastIndexOf('/') + 1) || 'file', mime: str(o.mime).toLowerCase() || 'application/octet-stream', size: Number.isFinite(size) && size >= 0 ? size : 0 })
  }
  // Apps put a link + a title in EXTRA_TEXT / EXTRA_SUBJECT; join them unless the text already has the subject.
  const text0 = str(r.text).trim()
  const subject = str(r.subject).trim()
  const text = text0 ? (subject && !text0.includes(subject) && files.length === 0 ? `${subject}\n${text0}` : text0) : null
  const skippedN = Number(r.skipped)
  const skipped = Number.isFinite(skippedN) && skippedN > 0 ? Math.floor(skippedN) : 0
  if (files.length === 0 && !text && skipped === 0) return null
  return { files, text, skipped, target: r.target === 'connect' ? 'connect' : 'chat' }
}

// ---- pending-share inbox (module state: survives navigation, read by the Share to… screen)
let pending: IncomingShare | null = null
const listeners = new Set<() => void>()
export function setPendingShare(s: IncomingShare | null): void { pending = s; listeners.forEach((l) => l()) }
export function getPendingShare(): IncomingShare | null { return pending }
export function subscribePendingShare(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l) } }
