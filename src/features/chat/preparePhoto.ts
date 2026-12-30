import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { File } from 'expo-file-system'
import { photoTarget, type PhotoQuality } from './mediaPrefs'

/** Files made by the photo editor (modules/exi-media) are already sized for the chosen quality. */
export function isEditorOutput(uri: string): boolean {
  return /\/exi-media\/photo-[^/]+\.jpg$/.test(uri)
}

/**
 * Shrink a picked photo to the chosen quality before it's encrypted and sent (WhatsApp "Standard" vs
 * "HD"). GIFs, small images and photos the editor already rendered are sent as they are.
 */
export async function preparePhoto(a: { uri: string; width?: number; height?: number; mimeType?: string | null }, quality: PhotoQuality): Promise<{ bytes: Uint8Array; uri: string; width?: number; height?: number; mime: string }> {
  const mime = a.mimeType ?? 'image/jpeg'
  const { maxSide, compress } = photoTarget(quality)
  const longest = Math.max(a.width ?? 0, a.height ?? 0)
  if (mime === 'image/gif' || (longest > 0 && longest <= maxSide && (quality === 'hd' || isEditorOutput(a.uri)))) {
    return { bytes: await new File(a.uri).bytes(), uri: a.uri, width: a.width, height: a.height, mime }
  }
  let ctx = ImageManipulator.manipulate(a.uri)
  if (longest > maxSide) ctx = (a.width ?? 0) >= (a.height ?? 0) ? ctx.resize({ width: maxSide }) : ctx.resize({ height: maxSide })
  const img = await ctx.renderAsync()
  const out = await img.saveAsync({ compress, format: SaveFormat.JPEG })
  return { bytes: await new File(out.uri).bytes(), uri: out.uri, width: out.width, height: out.height, mime: 'image/jpeg' }
}
