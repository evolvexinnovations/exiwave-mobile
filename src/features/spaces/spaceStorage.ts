import { useMessageStore } from '../chat/messageStore'
import { localFile, localStoreBytes } from '../chat/localMedia'
import { clearConversationMedia } from '../chat/storageUsage'
import { breakdown, spaceOfChat, type Breakdown, type Space } from './spaceModel'
import { useSpacePrefs } from './spacePrefs'

/**
 * 23 Dec (Circle / Group settings → Storage Usage): media this phone keeps for a space's chats, split into photos,
 * videos, documents and other files, measured on disk (one stat per attachment, computed when the page opens).
 * "Of total" = all ExiWave media stored on this phone.
 */
export type SpaceUsage = Breakdown & { storeBytes: number; chats: number }

function keysOf(space: Exclude<Space, 'channels'>): string[] {
  const ids = useSpacePrefs.getState().circleChatIds
  return Object.keys(useMessageStore.getState().byConversation).filter((k) => spaceOfChat(k, ids) === space)
}

export function spaceUsage(space: Exclude<Space, 'channels'>): SpaceUsage {
  const bc = useMessageStore.getState().byConversation
  const keys = keysOf(space)
  const files: { mime?: string; fileName?: string; bytes: number }[] = []
  for (const k of keys) {
    for (const m of bc[k] ?? []) {
      const tid = m.body.transferId
      if (!tid) continue
      let bytes = 0
      try { const f = localFile(tid, m.body.fileName); bytes = f.exists ? (f.size ?? 0) : 0 } catch { bytes = 0 }
      if (bytes > 0) files.push({ mime: m.body.mimeType, fileName: m.body.fileName, bytes })
    }
  }
  const b = breakdown(files)
  return { ...b, storeBytes: Math.max(localStoreBytes(), b.total), chats: keys.length }
}

/** "Clear … Cache": deletes the downloaded media of every chat in the space (messages stay). */
export function clearSpaceMedia(space: Exclude<Space, 'channels'>): { files: number; bytes: number } {
  let files = 0, bytes = 0
  for (const k of keysOf(space)) { const r = clearConversationMedia(k); files += r.files; bytes += r.bytes }
  return { files, bytes }
}
