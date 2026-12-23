/**
 * Where a wallpaper photo sits behind a chat (pure, unit-tested in test/r1116-settings.test.ts).
 *
 * The photo always covers the whole chat area ("cover"), zoomed by `zoom` (1–4). Its position is kept
 * as the point of the photo that sits at the centre of the chat (`cx`, `cy`, fractions 0–1 of the
 * photo's width/height). Storing that point instead of pixels makes the framing chosen in the
 * full-screen editor look the same in a chat (a slightly smaller area) and on any phone size: the
 * same part of the photo stays in the middle, and it is clamped so no empty edge ever shows.
 */
export const MIN_ZOOM = 1
export const MAX_ZOOM = 4
export const MAX_DIM = 0.7

export interface PhotoFraming { zoom: number; cx: number; cy: number }
export const DEFAULT_FRAMING: PhotoFraming = { zoom: 1, cx: 0.5, cy: 0.5 }

export interface Box { width: number; height: number }
export interface ImageSize { width: number; height: number }
export interface FrameRect { left: number; top: number; width: number; height: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export function clampZoom(z: number): number {
  return Number.isFinite(z) ? clamp(z, MIN_ZOOM, MAX_ZOOM) : MIN_ZOOM
}

export function clampDim(d: number): number {
  return Number.isFinite(d) ? clamp(d, 0, MAX_DIM) : 0
}

/** Size of the photo on screen: just covering the box at zoom 1, larger when zoomed. */
export function displaySize(box: Box, img: ImageSize, zoom: number): { width: number; height: number } {
  const iw = Math.max(1, img.width), ih = Math.max(1, img.height)
  const s = Math.max(box.width / iw, box.height / ih) * clampZoom(zoom)
  return { width: iw * s, height: ih * s }
}

/** The photo's rectangle inside the box for a framing (always covers the box). */
export function frameRect(box: Box, img: ImageSize, f: PhotoFraming): FrameRect {
  const d = displaySize(box, img, f.zoom)
  const left = clamp(box.width / 2 - clamp(f.cx, 0, 1) * d.width, box.width - d.width, 0)
  const top = clamp(box.height / 2 - clamp(f.cy, 0, 1) * d.height, box.height - d.height, 0)
  return { left, top, width: d.width, height: d.height }
}

/** The framing that matches a rectangle (after the clamp, so it never points past an edge). */
export function framingFromRect(box: Box, img: ImageSize, zoom: number, left: number, top: number): PhotoFraming {
  const d = displaySize(box, img, zoom)
  const l = clamp(left, box.width - d.width, 0)
  const t = clamp(top, box.height - d.height, 0)
  return { zoom: clampZoom(zoom), cx: (box.width / 2 - l) / d.width, cy: (box.height / 2 - t) / d.height }
}

/**
 * One gesture step: start from the framing when the fingers landed, move by (dx, dy) px and scale by
 * the pinch ratio around the centre of the box. Returns the new, clamped framing.
 */
export function applyGesture(box: Box, img: ImageSize, start: PhotoFraming, dx: number, dy: number, pinchRatio = 1): PhotoFraming {
  const zoom = clampZoom(start.zoom * (Number.isFinite(pinchRatio) && pinchRatio > 0 ? pinchRatio : 1))
  const r0 = frameRect(box, img, start)
  // Keep the photo point under the box centre where it was, then add the finger movement.
  const d = displaySize(box, img, zoom)
  const cx0 = (box.width / 2 - r0.left) / r0.width
  const cy0 = (box.height / 2 - r0.top) / r0.height
  const left = box.width / 2 - cx0 * d.width + dx
  const top = box.height / 2 - cy0 * d.height + dy
  return framingFromRect(box, img, zoom, left, top)
}

/** Read a framing from a stored wallpaper, tolerating old wallpapers without one. */
export function framingOf(w: { zoom?: number; cx?: number; cy?: number }): PhotoFraming {
  return {
    zoom: clampZoom(w.zoom ?? 1),
    cx: typeof w.cx === 'number' && Number.isFinite(w.cx) ? clamp(w.cx, 0, 1) : 0.5,
    cy: typeof w.cy === 'number' && Number.isFinite(w.cy) ? clamp(w.cy, 0, 1) : 0.5
  }
}

/**
 * Which conversations an Apply touches (TC-312):
 * - 'chat': this chat only — its own wallpaper (an explicit override of the default);
 * - 'all': the default for all chats; this chat follows it again; other chats that have their own wallpaper keep it
 *   (an individual wallpaper is an explicit choice and wins over the default);
 * - 'everywhere': the default for all chats AND every chat's own wallpaper is removed, so every chat shows it.
 */
/** 'both' (21 Dec, tester row 18): this chat, and the other person's phone gets the same wallpaper for it. */
export type ApplyScope = 'all' | 'chat' | 'everywhere' | 'both'
export interface WallpaperWrite<W> { setDefault?: W | null; setChat?: { key: string; wallpaper: W }; clearChat?: string; clearAllChats?: true }

/** From Settings (no chat) an Apply is always the default ('everywhere' also clears the chats' own wallpapers). */
export function wallpaperWrite<W extends { kind: string }>(w: W, scope: ApplyScope, convKey: string | null): WallpaperWrite<W> {
  const asDefault = w.kind === 'none' ? null : w
  if (scope === 'everywhere') return { setDefault: asDefault, clearAllChats: true }
  if (!convKey || scope === 'all' || (scope === 'both' && !convKey.startsWith('direct:'))) return convKey ? { setDefault: asDefault, clearChat: convKey } : { setDefault: asDefault }
  return { setChat: { key: convKey, wallpaper: w } }
}

/** What a chat shows: its own wallpaper, else the default, else the built-in one. */
export function effectiveWallpaper<W>(key: string | null, perChat: Record<string, W>, def: W | null, builtin: W): W {
  return (key ? perChat[key] : undefined) ?? def ?? builtin
}

/** Chats other than `except` that have their own wallpaper (they keep it under "All chats"). */
export function ownWallpaperCount(perChat: Record<string, unknown>, except: string | null): number {
  return Object.keys(perChat).filter((k) => k !== except).length
}

export type PhotoProblem = 'gone' | 'format' | 'storage' | 'unknown'
/** TC-312: a meaningful reason when a chosen photo can't be turned into a wallpaper (never the permission text). */
export function wallpaperPhotoProblem(e: unknown): PhotoProblem {
  const m = String((e as { message?: string })?.message ?? e ?? '').toLowerCase()
  if (/enoent|no such file|not found|does not exist|filenotfound|no content provider|permission denial|securityexception/.test(m)) return 'gone'
  if (/decode|unsupported|format|bitmap|not an image|image data|invalid image/.test(m)) return 'format'
  if (/enospc|no space|disk full|write|ioexception|storage/.test(m)) return 'storage'
  return 'unknown'
}
