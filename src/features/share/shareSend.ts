import { File } from 'expo-file-system'
import { Image } from 'react-native'
import { useMessageStore, directKey, groupKey } from '../chat/messageStore'
import { ALLOWED_MIME, MAX_ATTACHMENT_BYTES } from '../chat/attachments'
import { blockedReason } from '../chat/fileSafety'
import { preparePhoto } from '../chat/preparePhoto'
import type { ForwardTarget } from '../chat/parityUi'
import type { IncomingShare, SharedFile } from './shareModel'
import { postMediaStatus, postTextStatus, videoPayload, TEXT_BACKGROUNDS } from '../status/model'

/**
 * "Share to…" → chats: every shared file goes to every picked chat as a normal (end-to-end encrypted)
 * attachment, the shared text as the first file's caption (or as a message when there's no file).
 *
 * 5 Dec (owner: "when I share an image to ExiWave it is not delivering"): photos from the gallery went as they
 * were — full-size camera files with no size, and HEIC / "image/*" ones as a plain file — while photos picked
 * inside a chat are shrunk and measured first. Shared photos now get the same treatment (JPEG, standard
 * quality, width/height known), and one chat failing no longer stops the rest.
 */
export type PreparedItem = { bytes: Uint8Array; fileName: string; mimeType: string; uri: string; width?: number; height?: number }

function sizeOf(uri: string): Promise<{ width: number; height: number } | null> {
  return new Promise((ok) => { try { Image.getSize(uri, (width, height) => ok({ width, height }), () => ok(null)) } catch { ok(null) } })
}

/** A shared photo as a chat photo (any image type but GIF → JPEG with its size); anything else as it is. */
export async function prepareShared(f: SharedFile): Promise<PreparedItem | null> {
  if (f.size > MAX_ATTACHMENT_BYTES && !f.mime.startsWith('image/')) return null
  if (f.mime.startsWith('image/') && f.mime !== 'image/gif') {
    const dims = await sizeOf(f.uri)
    try {
      const p = await preparePhoto({ uri: f.uri, width: dims?.width, height: dims?.height, mimeType: f.mime }, 'standard')
      const base = f.name.replace(/\.[^.]+$/, '') || 'photo'
      return { bytes: p.bytes, fileName: base + '.jpg', mimeType: 'image/jpeg', uri: p.uri, width: p.width, height: p.height }
    } catch {
      // The phone couldn't decode it: send it as it is when it's a type chats show as a photo.
      if (!ALLOWED_MIME.has(f.mime) || f.size > MAX_ATTACHMENT_BYTES) return null
      const bytes = await new File(f.uri).bytes()
      return { bytes, fileName: f.name, mimeType: f.mime, uri: f.uri, ...(dims ?? {}) }
    }
  }
  const bytes = await new File(f.uri).bytes()
  if (bytes.length > MAX_ATTACHMENT_BYTES || blockedReason(f.name, f.mime, bytes)) return null
  return { bytes, fileName: f.name, mimeType: ALLOWED_MIME.has(f.mime) ? f.mime : 'application/octet-stream', uri: f.uri }
}

export async function sendShareToChats(share: IncomingShare, targets: ForwardTarget[]): Promise<{ skipped: number; failed: number }> {
  const store = useMessageStore.getState()
  let skipped = 0, failed = 0
  const ready: PreparedItem[] = []
  for (const f of share.files) {
    try { const p = await prepareShared(f); if (p) ready.push(p); else skipped++ } catch { skipped++ }
  }
  const text = share.text?.trim() || ''
  for (const tg of targets) {
    const key = tg.kind === 'group' ? groupKey(tg.id) : directKey(tg.id)
    try {
      if (ready.length === 0) {
        if (!text) continue
        if (tg.kind === 'group') await store.sendGroup(tg.id, text)
        else await store.sendDirect(tg.id, text)
        continue
      }
      for (let i = 0; i < ready.length; i++) {
        const r = ready[i]
        try {
          await store.sendAttachment(key, { bytes: r.bytes, fileName: r.fileName, mimeType: r.mimeType, size: r.bytes.length, localUri: r.uri,
            ...(r.width && r.height ? { width: r.width, height: r.height } : {}), ...(i === 0 && text ? { caption: text } : {}) })
        } catch { failed++ }   // stays in that chat as "failed" with retry (and retries by itself when temporary)
      }
    } catch { failed++ }
  }
  return { skipped, failed }
}

/** "My status": each shared photo / video becomes a status (caption = the shared text on the first); text alone → a text status. */
export async function sendShareToStatus(share: IncomingShare): Promise<{ posted: number; failed: number }> {
  let posted = 0, failed = 0
  const text = share.text?.trim() || ''
  const media = share.files.filter((f) => f.mime.startsWith('image/') || f.mime.startsWith('video/'))
  if (media.length === 0) {
    if (!text) return { posted, failed }
    try { await postTextStatus(text, TEXT_BACKGROUNDS[0]); posted++ } catch { failed++ }
    return { posted, failed }
  }
  for (let i = 0; i < media.length; i++) {
    const f = media[i]
    const caption = i === 0 && text ? text.slice(0, 700) : undefined
    try {
      if (f.mime.startsWith('image/')) {
        const p = await prepareShared(f)
        if (!p) { failed++; continue }
        await postMediaStatus('image', { bytes: p.bytes, mimeType: p.mimeType, width: p.width, height: p.height, caption })
      } else {
        const v = await videoPayload(f.uri, f.size)
        await postMediaStatus('video', { ...v, mimeType: f.mime, caption })
      }
      posted++
    } catch { failed++ }
  }
  return { posted, failed }
}
