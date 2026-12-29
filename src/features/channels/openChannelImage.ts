import { File, Directory, Paths } from 'expo-file-system'
import { Buffer } from 'buffer'
import { router } from 'expo-router'

import { parseDataUri } from './dataUri'
export { parseDataUri }

/**
 * 28 Dec (tester rows 22–23 + owner's picture): a channel's photo / cover opens full screen ("Profile Photo",
 * "Channel Cover") with download and share. The image is a data URI in memory; the viewer needs a file.
 */
export function openChannelImage(dataUri: string | null | undefined, title: string, fileBase: string): boolean {
  const p = parseDataUri(dataUri)
  if (!p) return false
  try {
    const dir = new Directory(Paths.cache, 'channel-images')
    if (!dir.exists) dir.create({ intermediates: true })
    const ext = p.mime.includes('png') ? 'png' : p.mime.includes('gif') ? 'gif' : p.mime.includes('webp') ? 'webp' : 'jpg'
    const f = new File(dir, `${fileBase.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60)}.${ext}`)
    f.write(new Uint8Array(Buffer.from(p.base64, 'base64')))
    router.push({ pathname: '/viewer', params: { uri: f.uri, mime: p.mime, name: title, fname: `${fileBase}.${ext}`, plain: '1' } })
    return true
  } catch { return false }
}
