/**
 * Sticker maker: a square crop of a photo, saved as a 512×512 WebP into "My stickers"
 * (WhatsApp's sticker size). Pure plan (unit-tested); the screen runs it with expo-image-manipulator.
 */
export const STICKER_SIZE = 512
export const STICKER_FORMAT = 'webp' as const
/** WhatsApp keeps static stickers under 100 KB; try a lower quality if the first pass is bigger. */
export const STICKER_MAX_BYTES = 100 * 1024
export const STICKER_QUALITIES = [0.8, 0.6, 0.4] as const

export type CropRect = { originX: number; originY: number; width: number; height: number }

/** Force a square inside the image (the crop UI already does; this guards rounding). */
export function squareCrop(r: CropRect, imageW: number, imageH: number): CropRect {
  const size = Math.max(1, Math.floor(Math.min(r.width, r.height, imageW, imageH)))
  const originX = Math.max(0, Math.min(imageW - size, Math.round(r.originX)))
  const originY = Math.max(0, Math.min(imageH - size, Math.round(r.originY)))
  return { originX, originY, width: size, height: size }
}

export function stickerId(now: number, rand: string): string {
  return `mk_${now.toString(36)}_${rand}`
}

export function stickerFileName(id: string): string {
  return `${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.webp`
}

/** First quality whose output fits, or the last one tried. */
export function pickQuality(sizes: { q: number; bytes: number }[]): number {
  return (sizes.find((s) => s.bytes <= STICKER_MAX_BYTES) ?? sizes[sizes.length - 1]).q
}
