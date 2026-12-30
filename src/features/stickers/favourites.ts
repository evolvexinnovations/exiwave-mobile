import { File, Directory, Paths } from 'expo-file-system'
import { useChatExtras, type SavedSticker } from '../chat/chatExtras'
import { favouriteIdForBytes, favouriteIdForEmoji, favouriteExt } from './favouriteId'

function dir(): Directory {
  const d = new Directory(Paths.document, 'exiwave-stickers')
  try { if (!d.exists) d.create({ intermediates: true }) } catch { /* exists */ }
  return d
}

/**
 * Save a sticker to Favourites from a file already on this phone. The copy lives in the app's own sticker
 * folder (it survives clearing the chat). Returns 'exists' when the same sticker is already a favourite.
 */
export async function saveFavouriteFromFile(uri: string, mime?: string, width?: number, height?: number): Promise<'saved' | 'exists'> {
  const bytes = await new File(uri).bytes()
  const id = favouriteIdForBytes(bytes)
  if (useChatExtras.getState().savedStickers.some((s) => s.id === id)) return 'exists'
  const dest = new File(dir(), `${id}.${favouriteExt(mime)}`)
  if (!dest.exists) await new File(uri).copy(dest, { overwrite: true })
  const entry: SavedSticker = { id, uri: dest.uri, width, height, savedAt: new Date().toISOString() }
  return useChatExtras.getState().saveSticker(entry)
}

/** Save an emoji sticker (a big emoji sent as a sticker) to Favourites. */
export function saveFavouriteEmoji(emoji: string): 'saved' | 'exists' {
  return useChatExtras.getState().saveSticker({ id: favouriteIdForEmoji(emoji), uri: '', emoji: emoji.trim(), savedAt: new Date().toISOString() })
}
