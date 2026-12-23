import { File } from 'expo-file-system'
import { useMessageStore, directKey, groupKey } from '../chat/messageStore'
import type { ForwardTarget } from '../chat/parityUi'
import type { StatusBody } from './model'

/**
 * 5 Dec: "Forward" a status to chats — the photo / video / voice file (already decrypted on this phone) as a normal
 * end-to-end encrypted attachment with its caption, or the text of a text status. Who posted it is not added.
 * Returns how many chats it could not be sent to (each failure stays as a "failed" bubble with retry in that chat).
 */
export async function forwardStatus(body: StatusBody | null, kind: string, uri: string | null, targets: ForwardTarget[]): Promise<{ failed: number }> {
  const store = useMessageStore.getState()
  let failed = 0
  let bytes: Uint8Array | null = null
  if (kind !== 'text') {
    if (!uri) return { failed: targets.length }
    bytes = await new File(uri).bytes()
  }
  const mime = body?.mimeType ?? (kind === 'image' ? 'image/jpeg' : kind === 'video' ? 'video/mp4' : 'audio/mp4')
  const ext = mime.split('/')[1]?.split(';')[0] ?? 'bin'
  for (const tg of targets) {
    try {
      if (kind === 'text') {
        const text = body?.text?.trim()
        if (!text) { failed++; continue }
        if (tg.kind === 'group') await store.sendGroup(tg.id, text); else await store.sendDirect(tg.id, text)
      } else {
        const key = tg.kind === 'group' ? groupKey(tg.id) : directKey(tg.id)
        await store.sendAttachment(key, { bytes: bytes!, fileName: `status.${ext}`, mimeType: mime, size: bytes!.length, localUri: uri!,
          width: body?.width, height: body?.height, durationMs: body?.durationMs, ...(body?.text ? { caption: body.text } : {}) })
      }
    } catch { failed++ }
  }
  return { failed }
}
