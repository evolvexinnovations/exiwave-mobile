import { File, Directory, Paths } from 'expo-file-system'
import { Buffer } from 'buffer'
import type { AssistantResult } from '../../modules/types'
import { hasNewImage, imageExt, withImageFile } from './exiImageModel'

/** Writes a new Exi image into the app's own folder and returns the result to keep (file path, no base64). */
export async function keepExiImage(r: AssistantResult): Promise<AssistantResult> {
  if (!hasNewImage(r)) return r
  const d = r.data as Record<string, unknown>
  try {
    const dir = new Directory(Paths.document, 'exi-images')
    if (!dir.exists) dir.create({ intermediates: true })
    const f = new File(dir, `exi-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${imageExt(d.mime)}`)
    f.write(new Uint8Array(Buffer.from(String(d.imageBase64), 'base64')))
    return withImageFile(r, f.uri)
  } catch {
    return withImageFile(r, null)
  }
}
