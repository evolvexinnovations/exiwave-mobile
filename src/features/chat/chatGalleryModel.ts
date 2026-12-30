import { imageMimeFromName, type GalleryAsset } from '../status/r1116Model'
import type { PickedMedia } from './MediaSendSheet'

/** A gallery grid item → the chat send preview's item (gallery durations are seconds; the preview wants ms). */
export function galleryToPicked(g: GalleryAsset): PickedMedia {
  const video = g.mediaType === 'video'
  return {
    uri: g.uri, type: video ? 'video' : 'image',
    mimeType: video ? (g.filename?.toLowerCase().endsWith('.3gp') ? 'video/3gpp' : 'video/mp4') : imageMimeFromName(g.filename),
    fileName: g.filename ?? null, width: g.width, height: g.height,
    duration: video && g.duration != null ? Math.round(g.duration * 1000) : null
  }
}
