// Pure square-crop geometry (no React Native) so it is unit-tested.
// The image is shown "cover" inside a square frame, zoomed by `zoom` (≥1) and moved by (tx, ty) px.

export type CropGeometry = { imageW: number; imageH: number; frame: number }

function displayScale(g: CropGeometry, zoom: number): number {
  return Math.max(g.frame / g.imageW, g.frame / g.imageH) * zoom
}

/** Keep the image covering the whole frame: no empty edges. */
export function clampOffset(g: CropGeometry, zoom: number, tx: number, ty: number): { tx: number; ty: number } {
  const s = displayScale(g, zoom)
  const maxX = Math.max(0, (g.imageW * s - g.frame) / 2)
  const maxY = Math.max(0, (g.imageH * s - g.frame) / 2)
  return { tx: Math.max(-maxX, Math.min(maxX, tx)), ty: Math.max(-maxY, Math.min(maxY, ty)) }
}

/** The frame's square, in the original image's pixels, always inside the image. */
export function cropRect(g: CropGeometry, zoom: number, tx: number, ty: number): { originX: number; originY: number; width: number; height: number } {
  const { tx: x, ty: y } = clampOffset(g, zoom, tx, ty)
  const s = displayScale(g, zoom)
  const size = Math.min(g.frame / s, g.imageW, g.imageH)
  const originX = Math.max(0, Math.min(g.imageW - size, ((g.imageW * s - g.frame) / 2 - x) / s))
  const originY = Math.max(0, Math.min(g.imageH - size, ((g.imageH * s - g.frame) / 2 - y) / s))
  return { originX: Math.round(originX), originY: Math.round(originY), width: Math.floor(size), height: Math.floor(size) }
}

// ---- rectangular frames (community cover banner, TC-247). Same rules, separate width and height.

export type RectGeometry = { imageW: number; imageH: number; frameW: number; frameH: number }

function rectScale(g: RectGeometry, zoom: number): number {
  return Math.max(g.frameW / g.imageW, g.frameH / g.imageH) * zoom
}

export function clampOffsetRect(g: RectGeometry, zoom: number, tx: number, ty: number): { tx: number; ty: number } {
  const s = rectScale(g, zoom)
  const maxX = Math.max(0, (g.imageW * s - g.frameW) / 2)
  const maxY = Math.max(0, (g.imageH * s - g.frameH) / 2)
  return { tx: Math.max(-maxX, Math.min(maxX, tx)), ty: Math.max(-maxY, Math.min(maxY, ty)) }
}

/** The frame's rectangle in the original image's pixels, always inside the image, keeping the frame's shape. */
export function cropRectRect(g: RectGeometry, zoom: number, tx: number, ty: number): { originX: number; originY: number; width: number; height: number } {
  const { tx: x, ty: y } = clampOffsetRect(g, zoom, tx, ty)
  const s = rectScale(g, zoom)
  const width = Math.min(g.frameW / s, g.imageW)
  const height = Math.min(g.frameH / s, g.imageH)
  const originX = Math.max(0, Math.min(g.imageW - width, ((g.imageW * s - g.frameW) / 2 - x) / s))
  const originY = Math.max(0, Math.min(g.imageH - height, ((g.imageH * s - g.frameH) / 2 - y) / s))
  return { originX: Math.round(originX), originY: Math.round(originY), width: Math.floor(width), height: Math.floor(height) }
}

/** 17 Dec (tester TC31/TC35): the photo framing zooms between 1× and MAX_ZOOM. */
export const MAX_ZOOM = 4

/** The next − / + zoom step (half a step each press), kept between 1× and MAX_ZOOM. */
export function nextZoomStep(zoom: number, dir: 1 | -1): number {
  const z = Math.round((zoom + dir * 0.5) * 2) / 2
  return Math.min(MAX_ZOOM, Math.max(1, z))
}
