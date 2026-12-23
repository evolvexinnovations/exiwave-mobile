import { File, Paths } from 'expo-file-system'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { MAX_THUMB_CHARS, setLinkThumbMaker } from './linkPreview'

/**
 * 22 Dec: the link card's small picture, made on the SENDER's phone: the page's og:image is downloaded once,
 * shrunk to a ~12 KB JPEG and sent inside the encrypted message, so receivers draw it without visiting the site.
 */
async function makeLinkThumb(imageUrl: string): Promise<string | null> {
  const dest = new File(Paths.cache, `lp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.img`)
  try {
    const got = await File.downloadFileAsync(imageUrl, dest, { idempotent: true })
    if (got.size > 8 * 1024 * 1024) return null
    for (const [width, compress] of [[360, 0.55], [260, 0.45], [180, 0.4]] as const) {
      const img = await ImageManipulator.manipulate(got.uri).resize({ width }).renderAsync()
      const out = await img.saveAsync({ base64: true, compress, format: SaveFormat.JPEG })
      const uri = out.base64 ? `data:image/jpeg;base64,${out.base64}` : null
      if (uri && uri.length <= MAX_THUMB_CHARS) return uri
    }
    return null
  } catch { return null } finally { try { if (dest.exists) dest.delete() } catch { /* cache file; ignore */ } }
}

setLinkThumbMaker(makeLinkThumb)
