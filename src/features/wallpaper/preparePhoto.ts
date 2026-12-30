import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { importWallpaperPhoto } from '../chat/wallpaper'

/** Longest side kept for a wallpaper: sharp on any phone, light enough to sit behind every chat. */
const MAX_SIDE = 2400

/**
 * Turn a gallery photo into a wallpaper file inside ExiWave: upright (EXIF rotation applied), at most
 * 2400 px on its long side, JPEG, copied into the app's private wallpaper folder. Returns the file
 * and its real pixel size (needed to place it exactly as framed in the editor).
 */
export async function prepareWallpaperPhoto(sourceUri: string): Promise<{ uri: string; width: number; height: number }> {
  const first = await ImageManipulator.manipulate(sourceUri).renderAsync()
  const scale = Math.min(1, MAX_SIDE / Math.max(1, first.width, first.height))
  const ref = scale < 1
    ? await ImageManipulator.manipulate(sourceUri).resize({ width: Math.round(first.width * scale) }).renderAsync()
    : first
  const out = await ref.saveAsync({ compress: 0.85, format: SaveFormat.JPEG })
  const uri = await importWallpaperPhoto(out.uri)
  return { uri, width: out.width || ref.width, height: out.height || ref.height }
}
