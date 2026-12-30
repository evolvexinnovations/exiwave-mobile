/**
 * Photo / video editor model (tester rows 82–111, 23 Nov) — pure TypeScript, no React Native, unit-tested in
 * test/r1123-editor.test.ts.
 *
 * Coordinates: the edited picture is "the frame" = the source as shown (EXIF / rotation metadata applied),
 * turned clockwise by `rotation`, then cut to `crop`. `crop` is a fraction of the TURNED source (0..1, top-left
 * origin). Every overlay (drawing, text, sticker) is placed in fractions of the FRAME (x/y 0..1 from the
 * top-left) and sized in fractions of the frame WIDTH — the React Native preview and the native renderer
 * (modules/exi-media) both read these numbers, so what is sent looks like what was seen at any resolution.
 */

export type Rotation = 0 | 90 | 180 | 270
export type CropRect = { x: number; y: number; w: number; h: number }
export const FULL_CROP: CropRect = { x: 0, y: 0, w: 1, h: 1 }

export type StrokeOverlay = { type: 'path'; id: string; color: string; width: number; points: number[] }
export type TextBg = 'none' | 'solid' | 'soft'
export type TextOverlay = { type: 'text'; id: string; text: string; color: string; size: number; bg: TextBg; bgColor: string; x: number; y: number; rotation?: number }
export type EmojiOverlay = { type: 'emoji'; id: string; text: string; size: number; x: number; y: number; rotation?: number; color?: string }
/** GIF / sticker image: `uri` is a file on this phone (downloaded first); `w` = width as a fraction of the frame width; `aspect` = h / w. */
export type ImageOverlay = { type: 'image'; id: string; uri: string; remote?: string; w: number; aspect: number; x: number; y: number; rotation?: number }
export type Overlay = StrokeOverlay | TextOverlay | EmojiOverlay | ImageOverlay

export type FilterId = 'original' | 'vivid' | 'warm' | 'cool' | 'mono' | 'sepia' | 'fade' | 'drama' | 'noir' | 'pop'
export interface EditState {
  rotation: Rotation
  /** 28 Dec (tester row 14): mirror left↔right, applied after the rotation (before the crop). */
  flipH?: boolean
  crop: CropRect
  filter: FilterId
  overlays: Overlay[]
}
export const EMPTY_EDIT: EditState = { rotation: 0, crop: FULL_CROP, filter: 'original', overlays: [] }

export function hasEdits(s: EditState): boolean {
  return s.rotation !== 0 || !isFullCrop(s.crop) || s.filter !== 'original' || s.overlays.length > 0
}

export function isFullCrop(c: CropRect): boolean {
  return c.x <= 0.001 && c.y <= 0.001 && c.w >= 0.999 && c.h >= 0.999
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round4 = (v: number) => Math.round(v * 10000) / 10000

// ---------------------------------------------------------------- filters

/** A filter = 3×3 colour matrix (row-major, applied first), then Media3-style contrast (-1..1), then brightness (-1..1). */
export type FilterDef = { id: FilterId; m3: number[]; contrast: number; brightness: number }

const LR = 0.2126, LG = 0.7152, LB = 0.0722
export function saturationM3(s: number): number[] {
  return [
    LR * (1 - s) + s, LG * (1 - s), LB * (1 - s),
    LR * (1 - s), LG * (1 - s) + s, LB * (1 - s),
    LR * (1 - s), LG * (1 - s), LB * (1 - s) + s
  ]
}
export function mulM3(a: number[], b: number[]): number[] {
  const o = new Array<number>(9).fill(0)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j]
  return o
}
const scaleM3 = (r: number, g: number, b: number) => [r, 0, 0, 0, g, 0, 0, 0, b]
const IDENTITY_M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
const SEPIA_M3 = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131]

export const FILTERS: FilterDef[] = [
  { id: 'original', m3: IDENTITY_M3, contrast: 0, brightness: 0 },
  { id: 'vivid', m3: saturationM3(1.4), contrast: 0.08, brightness: 0 },
  { id: 'warm', m3: mulM3(scaleM3(1.08, 1, 0.86), saturationM3(1.1)), contrast: 0.03, brightness: 0.02 },
  { id: 'cool', m3: mulM3(scaleM3(0.9, 1, 1.12), saturationM3(1.05)), contrast: 0.03, brightness: 0 },
  { id: 'mono', m3: saturationM3(0), contrast: 0.05, brightness: 0 },
  { id: 'sepia', m3: SEPIA_M3, contrast: 0, brightness: 0 },
  { id: 'fade', m3: saturationM3(0.75), contrast: -0.15, brightness: 0.06 },
  { id: 'drama', m3: saturationM3(1.15), contrast: 0.25, brightness: -0.03 },
  { id: 'noir', m3: saturationM3(0), contrast: 0.35, brightness: -0.04 },
  { id: 'pop', m3: saturationM3(1.6), contrast: 0.12, brightness: 0.01 }
]

export function filterDef(id: FilterId): FilterDef {
  return FILTERS.find((f) => f.id === id) ?? FILTERS[0]
}

/** Media3's Contrast: out = f·(in − 0.5) + 0.5 with f = (1 + c) / (1.0001 − c). */
export function contrastFactor(c: number): number {
  if (c === 0) return 1 // no Contrast effect is added for 0
  const cc = clamp(c, -1, 1)
  return (1 + cc) / (1.0001 - cc)
}

/**
 * The same filter as one 4×5 matrix (row-major, offsets in 0..1 units) — for the photo renderer (Android
 * ColorMatrix, offsets ×255 natively) and the preview (SVG feColorMatrix).
 */
export function colorMatrix20(id: FilterId): number[] {
  const f = filterDef(id)
  const k = contrastFactor(f.contrast)
  const off = 0.5 * (1 - k) + f.brightness
  const m = f.m3
  return [
    k * m[0], k * m[1], k * m[2], 0, off,
    k * m[3], k * m[4], k * m[5], 0, off,
    k * m[6], k * m[7], k * m[8], 0, off,
    0, 0, 0, 1, 0
  ].map(round4)
}

/** Applies a 4×5 matrix to one RGB colour (0..1) — used by tests and the video preview tint. */
export function applyMatrix20(m: number[], rgb: [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb
  const ch = (i: number) => clamp(m[i * 5] * r + m[i * 5 + 1] * g + m[i * 5 + 2] * b + m[i * 5 + 4], 0, 1)
  return [ch(0), ch(1), ch(2)]
}

// ---------------------------------------------------------------- geometry

export function rotatedSize(w: number, h: number, r: Rotation): { w: number; h: number } {
  return r % 180 === 0 ? { w, h } : { w: h, h: w }
}

/** Pixel size of the edited frame. */
export function frameSize(srcW: number, srcH: number, s: Pick<EditState, 'rotation' | 'crop'>): { w: number; h: number } {
  const r = rotatedSize(srcW, srcH, s.rotation)
  return { w: Math.max(1, r.w * s.crop.w), h: Math.max(1, r.h * s.crop.h) }
}

export function nextRotation(r: Rotation): Rotation {
  return (((r + 90) % 360) as Rotation)
}

/** A crop of the turned picture after turning it 90° more (clockwise): the same part of the photo stays selected. */
export function rotateCropCW(c: CropRect): CropRect {
  return { x: round4(1 - (c.y + c.h)), y: round4(c.x), w: round4(c.h), h: round4(c.w) }
}

/** Overlays after turning the frame 90° clockwise: positions turn with the picture; sizes follow the new frame width. */
export function rotateOverlaysCW(list: Overlay[], frameW: number, frameH: number): Overlay[] {
  const k = frameW / Math.max(1, frameH) // old width / new width
  return list.map((o) => {
    if (o.type === 'path') {
      const pts: number[] = []
      for (let i = 0; i + 1 < o.points.length; i += 2) pts.push(round4(1 - o.points[i + 1]), round4(o.points[i]))
      return { ...o, points: pts, width: round4(o.width * k) }
    }
    const moved = { x: round4(1 - o.y), y: round4(o.x) }
    if (o.type === 'image') return { ...o, ...moved, w: round4(o.w * k) }
    return { ...o, ...moved, size: round4(o.size * k) }
  })
}

/** Overlays after changing the crop: they stay on the same spot of the photo. */
export function recropOverlays(list: Overlay[], from: CropRect, to: CropRect): Overlay[] {
  const mx = (x: number) => round4((from.x + x * from.w - to.x) / to.w)
  const my = (y: number) => round4((from.y + y * from.h - to.y) / to.h)
  const k = from.w / to.w
  return list.map((o) => {
    if (o.type === 'path') {
      const pts: number[] = []
      for (let i = 0; i + 1 < o.points.length; i += 2) pts.push(mx(o.points[i]), my(o.points[i + 1]))
      return { ...o, points: pts, width: round4(o.width * k) }
    }
    if (o.type === 'image') return { ...o, x: mx(o.x), y: my(o.y), w: round4(o.w * k) }
    return { ...o, x: mx(o.x), y: my(o.y), size: round4(o.size * k) }
  })
}

/** Turn 90° clockwise, keeping the crop and the overlays on the same part of the picture. */
export function rotateEdit(s: EditState, srcW: number, srcH: number): EditState {
  const f = frameSize(srcW, srcH, s)
  // A mirrored picture turned clockwise on screen = the photo turned anticlockwise, then mirrored.
  const rotation = s.flipH ? ((((s.rotation + 270) % 360) as Rotation)) : nextRotation(s.rotation)
  return { ...s, rotation, crop: rotateCropCW(s.crop), overlays: rotateOverlaysCW(s.overlays, f.w, f.h) }
}

/** 28 Dec (tester row 14): Flip — mirror the picture; the crop box mirrors with it (same part of the photo). */
export function flipEdit(s: EditState): EditState {
  return { ...s, flipH: !s.flipH, crop: flipCropH(s.crop) }
}
export function flipCropH(c: CropRect): CropRect {
  return { ...c, x: round4(1 - c.x - c.w) }
}

/** New crop, overlays kept in place. */
export function recropEdit(s: EditState, crop: CropRect): EditState {
  return { ...s, crop, overlays: recropOverlays(s.overlays, s.crop, crop) }
}

/**
 * How the preview shows an edited frame inside a box: the frame (fit, centred), and inside it — clipped — the
 * whole turned picture shifted by the crop, and inside that the unturned media element turned around its
 * centre. Works the same for an <Image> and a <VideoView>.
 */
export function previewLayout(srcW: number, srcH: number, s: Pick<EditState, 'rotation' | 'crop'>, boxW: number, boxH: number) {
  const r = rotatedSize(Math.max(1, srcW), Math.max(1, srcH), s.rotation)
  const cw = r.w * s.crop.w
  const ch = r.h * s.crop.h
  const scale = Math.max(0.0001, Math.min(boxW / cw, boxH / ch))
  const frameW = cw * scale
  const frameH = ch * scale
  const turnedW = r.w * scale
  const turnedH = r.h * scale
  const mediaW = Math.max(1, srcW) * scale
  const mediaH = Math.max(1, srcH) * scale
  return {
    scale, frameW, frameH,
    frameLeft: (boxW - frameW) / 2, frameTop: (boxH - frameH) / 2,
    turnedLeft: -s.crop.x * turnedW, turnedTop: -s.crop.y * turnedH, turnedW, turnedH,
    mediaLeft: (turnedW - mediaW) / 2, mediaTop: (turnedH - mediaH) / 2, mediaW, mediaH
  }
}

// ---------------------------------------------------------------- crop tool

/**
 * 17 Dec (tester TC37): "Free" is gone; "Original" comes first — the whole picture at its own shape (the box
 * keeps that shape while you drag it). Its aspect is the turned picture's, so pass the turned size.
 */
export type CropPreset = 'original' | 'square' | '4:5' | '3:4' | '9:16' | '16:9'
export const CROP_PRESETS: CropPreset[] = ['original', 'square', '4:5', '3:4', '9:16', '16:9']
export function presetAspect(p: CropPreset, turnedW?: number, turnedH?: number): number | null {
  switch (p) {
    case 'original': return turnedW && turnedH ? turnedW / turnedH : null
    case 'square': return 1
    case '4:5': return 4 / 5
    case '3:4': return 3 / 4
    case '9:16': return 9 / 16
    case '16:9': return 16 / 9
    default: return null
  }
}

/** The largest centred crop with a pixel aspect (w/h) in a turned picture of turnedW × turnedH. */
export function cropForAspect(aspect: number, turnedW: number, turnedH: number): CropRect {
  const picAspect = turnedW / Math.max(1, turnedH)
  if (aspect >= picAspect) {
    const h = picAspect / aspect
    return { x: 0, y: round4((1 - h) / 2), w: 1, h: round4(h) }
  }
  const w = aspect / picAspect
  return { x: round4((1 - w) / 2), y: 0, w: round4(w), h: 1 }
}

export type CropHandle = 'tl' | 'tr' | 'bl' | 'br' | 'move' | 't' | 'b' | 'l' | 'r'
export const MIN_CROP = 0.08

/**
 * One drag step of the crop box. dx/dy are fractions of the turned picture. With an aspect (pixel w/h), the
 * corner opposite the dragged one stays put and the box keeps its shape; never leaves the picture.
 */
export function dragCrop(c: CropRect, handle: CropHandle, dx: number, dy: number, aspect: number | null, turnedW: number, turnedH: number): CropRect {
  if (handle === 'move') {
    return { ...c, x: round4(clamp(c.x + dx, 0, 1 - c.w)), y: round4(clamp(c.y + dy, 0, 1 - c.h)) }
  }
  // 28 Dec (tester row 14): side handles move one edge; with a fixed shape the other side follows, centred.
  if (handle === 't' || handle === 'b' || handle === 'l' || handle === 'r') {
    const k = aspect ? aspect * (turnedH / Math.max(1, turnedW)) : null
    if (handle === 'l' || handle === 'r') {
      const right = c.x + c.w
      let w = clamp(handle === 'l' ? c.w - dx : c.w + dx, MIN_CROP, handle === 'l' ? right : 1 - c.x)
      let h = c.h
      let y = c.y
      if (k) { h = w / k; if (h > 1) { h = 1; w = h * k } const cyMid = c.y + c.h / 2; y = clamp(cyMid - h / 2, 0, 1 - h) }
      const x = handle === 'l' ? clamp(right - w, 0, 1 - w) : clamp(c.x, 0, 1 - w)
      return { x: round4(x), y: round4(y), w: round4(w), h: round4(h) }
    }
    const bottom = c.y + c.h
    let h = clamp(handle === 't' ? c.h - dy : c.h + dy, MIN_CROP, handle === 't' ? bottom : 1 - c.y)
    let w = c.w
    let x = c.x
    if (k) { w = h * k; if (w > 1) { w = 1; h = w / k } const cxMid = c.x + c.w / 2; x = clamp(cxMid - w / 2, 0, 1 - w) }
    const y = handle === 't' ? clamp(bottom - h, 0, 1 - h) : clamp(c.y, 0, 1 - h)
    return { x: round4(x), y: round4(y), w: round4(w), h: round4(h) }
  }
  const left = handle === 'tl' || handle === 'bl'
  const top = handle === 'tl' || handle === 'tr'
  // Anchor = the opposite corner.
  const ax = left ? c.x + c.w : c.x
  const ay = top ? c.y + c.h : c.y
  let w = clamp(left ? c.w - dx : c.w + dx, MIN_CROP, left ? ax : 1 - ax)
  let h = clamp(top ? c.h - dy : c.h + dy, MIN_CROP, top ? ay : 1 - ay)
  if (aspect) {
    const k = aspect * (turnedH / Math.max(1, turnedW)) // normalised w / h
    const maxW = left ? ax : 1 - ax
    const maxH = top ? ay : 1 - ay
    // Follow the larger movement, then fit inside the room the anchor leaves.
    if (Math.abs(dx) >= Math.abs(dy)) h = w / k
    else w = h * k
    if (w > maxW) { w = maxW; h = w / k }
    if (h > maxH) { h = maxH; w = h * k }
    if (w < MIN_CROP) { w = MIN_CROP; h = w / k }
    if (h < MIN_CROP) { h = MIN_CROP; w = h * k }
  }
  // Never bigger than the picture (an extreme shape on a very long picture keeps its shape, not the minimum).
  if (aspect) {
    const k = aspect * (turnedH / Math.max(1, turnedW))
    if (w > 1) { w = 1; h = w / k }
    if (h > 1) { h = 1; w = h * k }
  }
  w = Math.min(w, 1); h = Math.min(h, 1)
  // At the minimum size the anchor may have too little room: slide the box back inside the picture instead of
  // letting it hang over the edge (26 Nov: random drags found boxes partly outside the photo).
  const x = clamp(left ? ax - w : ax, 0, 1 - w)
  const y = clamp(top ? ay - h : ay, 0, 1 - h)
  return { x: round4(x), y: round4(y), w: round4(w), h: round4(h) }
}

// ---------------------------------------------------------------- drawing

/** Drops points closer than `minDist` (fractions) to the last kept one, so long strokes stay small. */
export function addPoint(points: number[], x: number, y: number, minDist = 0.004): number[] {
  const n = points.length
  const px = clamp(x, 0, 1), py = clamp(y, 0, 1)
  if (n >= 2) {
    const dx = px - points[n - 2], dy = py - points[n - 1]
    if (dx * dx + dy * dy < minDist * minDist) return points
  }
  return [...points, round4(px), round4(py)]
}

/** SVG path for a stroke in a frame of w × h (quadratic curves through midpoints — same as the native renderer). */
export function strokePath(points: number[], w: number, h: number): string {
  const n = Math.floor(points.length / 2)
  if (n === 0) return ''
  const X = (i: number) => (points[i * 2] * w).toFixed(1)
  const Y = (i: number) => (points[i * 2 + 1] * h).toFixed(1)
  if (n === 1) return `M${X(0)} ${Y(0)} L${X(0)} ${Y(0)}`
  let d = `M${X(0)} ${Y(0)}`
  for (let i = 1; i < n; i++) {
    const mx = ((points[(i - 1) * 2] + points[i * 2]) / 2 * w).toFixed(1)
    const my = ((points[(i - 1) * 2 + 1] + points[i * 2 + 1]) / 2 * h).toFixed(1)
    d += ` Q${X(i - 1)} ${Y(i - 1)} ${mx} ${my}`
  }
  d += ` L${X(n - 1)} ${Y(n - 1)}`
  return d
}

export const DRAW_COLORS = ['#FFFFFF', '#000000', '#EF4444', '#F97316', '#FACC15', '#22C55E', '#3B82F6', '#A855F7', '#EC4899'] as const
/** Brush sizes as a fraction of the frame width. */
export const BRUSH_SIZES = [0.008, 0.016, 0.03] as const
export const TEXT_SIZES = [0.05, 0.075, 0.1, 0.14] as const

let seq = 0
export function overlayId(prefix: string): string {
  seq = (seq + 1) % 1_000_000
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}`
}

/** Moves an overlay by a fraction of the frame, keeping its centre inside the frame. */
export function moveOverlay(o: Overlay, dx: number, dy: number): Overlay {
  if (o.type === 'path') {
    const pts = o.points.map((v, i) => round4(v + (i % 2 === 0 ? dx : dy)))
    return { ...o, points: pts }
  }
  return { ...o, x: round4(clamp(o.x + dx, 0, 1)), y: round4(clamp(o.y + dy, 0, 1)) }
}

/** 15 Dec (tester TC9): turn a sticker / text / emoji by `deg` degrees (two-finger twist), kept in -180..180. */
export function rotateOverlay(o: Overlay, deg: number): Overlay {
  if (o.type === 'path' || !Number.isFinite(deg) || deg === 0) return o
  let r = ((o.rotation ?? 0) + deg) % 360
  if (r > 180) r -= 360
  if (r <= -180) r += 360
  return { ...o, rotation: Math.round(r * 10) / 10 }
}

/**
 * One step of a two-finger gesture: how much bigger (ratio of finger distances) and how much it turned (degrees,
 * from the angle between the fingers). Tiny changes are ignored so a still hand doesn't jitter the sticker.
 */
export function pinchStep(prev: { dist: number; angle: number }, now: { dist: number; angle: number }): { scale: number; turn: number } {
  let scale = prev.dist > 0 && now.dist > 0 ? now.dist / prev.dist : 1
  if (Math.abs(scale - 1) < 0.01) scale = 1
  let turn = now.angle - prev.angle
  if (turn > 180) turn -= 360
  if (turn < -180) turn += 360
  if (Math.abs(turn) < 0.8) turn = 0
  return { scale, turn }
}

export function scaleOverlay(o: Overlay, factor: number): Overlay {
  const f = clamp(factor, 0.2, 5)
  if (o.type === 'path') return o
  if (o.type === 'image') return { ...o, w: round4(clamp(o.w * f, 0.05, 1.5)) }
  return { ...o, size: round4(clamp(o.size * f, 0.02, 0.6)) }
}

// ---------------------------------------------------------------- native specs

export type PhotoQualityKind = 'hd' | 'standard'
/** Photo output: HD keeps detail (same as the chat's HD), Standard is WhatsApp-sized. */
export function photoOutput(q: PhotoQualityKind): { maxSide: number; quality: number } {
  return q === 'hd' ? { maxSide: 4096, quality: 92 } : { maxSide: 1600, quality: 80 }
}

function overlaySpec(list: Overlay[]): object[] {
  return list.map((o) => {
    switch (o.type) {
      case 'path': return { type: 'path', color: o.color, width: o.width, points: o.points }
      case 'text': return { type: 'text', text: o.text, color: o.color, size: o.size, bg: o.bg, bgColor: o.bgColor, x: o.x, y: o.y, rotation: o.rotation ?? 0, bold: true }
      case 'emoji': return { type: 'emoji', text: o.text, size: o.size, x: o.x, y: o.y, rotation: o.rotation ?? 0, color: o.color ?? '#FFFFFF' }
      case 'image': return { type: 'image', uri: o.uri, w: o.w, x: o.x, y: o.y, rotation: o.rotation ?? 0 }
    }
  })
}

export function imageRenderSpec(uri: string, s: EditState, q: PhotoQualityKind) {
  const out = photoOutput(q)
  return {
    uri, rotation: s.rotation, ...(s.flipH ? { flipH: true } : {}), crop: s.crop,
    matrix: s.filter === 'original' ? null : colorMatrix20(s.filter),
    overlays: overlaySpec(s.overlays), maxSide: out.maxSide, quality: out.quality
  }
}

export type Trim = { startMs: number; endMs: number }
export type VideoPlan = { maxShortSide: number; maxLongSide: number; videoBitrate: number }
export type Music = { uri: string; name?: string; startMs: number }

export function videoExportSpec(uri: string, s: EditState, trim: Trim, plan: VideoPlan, opts: { hd: boolean; removeAudio?: boolean; music?: Music | null }) {
  const f = filterDef(s.filter)
  return {
    uri, startMs: Math.max(0, Math.round(trim.startMs)), endMs: Math.round(trim.endMs), rotation: s.rotation, crop: s.crop,
    filter: s.filter === 'original' ? null : { m3: f.m3.map(round4), contrast: f.contrast, brightness: f.brightness },
    overlays: overlaySpec(s.overlays), hd: opts.hd, ...plan,
    removeAudio: !!opts.removeAudio, music: opts.music ? { uri: opts.music.uri, startMs: Math.max(0, Math.round(opts.music.startMs)) } : null
  }
}

// ---------------------------------------------------------------- video: trim, quality, sizes

export const MIN_TRIM_MS = 1000

export function defaultTrim(durationMs: number, maxMs: number | null): Trim {
  const d = Math.max(0, durationMs)
  return { startMs: 0, endMs: maxMs ? Math.min(d, maxMs) : d }
}

/**
 * Moves one trim handle (or the whole window) to `ms`. The selection stays at least MIN_TRIM_MS and, when
 * there is a limit (status: 30 s), at most `maxMs` — dragging past it pulls the other handle along.
 */
export function moveTrim(t: Trim, which: 'start' | 'end' | 'window', ms: number, durationMs: number, maxMs: number | null): Trim {
  // The real length (a video under 1 s must not get a start before 0 — found 26 Nov); unknown length: the selection.
  const d = durationMs > 0 ? durationMs : Math.max(t.endMs, MIN_TRIM_MS)
  const minLen = Math.min(MIN_TRIM_MS, d)
  const within = (v: number, lo: number, hi: number) => clamp(v, lo, Math.max(lo, hi))
  if (which === 'window') {
    const len = Math.min(t.endMs - t.startMs, d)
    const start = within(ms, 0, d - len)
    return { startMs: Math.round(start), endMs: Math.round(start + len) }
  }
  if (which === 'start') {
    const start = within(ms, 0, Math.min(t.endMs, d) - minLen)
    let end = Math.min(t.endMs, d)
    if (maxMs && end - start > maxMs) end = start + maxMs
    return { startMs: Math.round(start), endMs: Math.round(Math.min(end, d)) }
  }
  const end = within(ms, Math.min(d, t.startMs + minLen), d)
  let start = t.startMs
  if (maxMs && end - start > maxMs) start = end - maxMs
  return { startMs: Math.round(Math.max(0, start)), endMs: Math.round(end) }
}

export function isTrimmed(t: Trim, durationMs: number): boolean {
  return t.startMs > 50 || t.endMs < durationMs - 50
}

export type VideoSource = { width: number; height: number; durationMs: number; size: number }

/** Bits per second of a file (0 when unknown). */
export function sourceBitrate(v: VideoSource): number {
  return v.durationMs > 0 && v.size > 0 ? Math.round((v.size * 8) / (v.durationMs / 1000)) : 0
}

/**
 * Chat video quality. HD = the original resolution (up to 1080p) at close to its own bitrate; Standard = 720p
 * at 2 Mbit/s like WhatsApp. `null` = send the file exactly as it is (no edits, and it already fits the choice).
 */
export function chatVideoPlan(v: VideoSource, edited: boolean, hd: boolean): VideoPlan | null {
  const short = Math.min(v.width, v.height)
  const br = sourceBitrate(v)
  if (hd) {
    if (!edited) return null
    return { maxShortSide: 1080, maxLongSide: 1920, videoBitrate: clamp(br > 0 ? br : 8_000_000, 2_000_000, 10_000_000) }
  }
  if (!edited && short > 0 && short <= 720 && br > 0 && br <= 2_600_000) return null
  return { maxShortSide: 720, maxLongSide: 1280, videoBitrate: 2_000_000 }
}

/** Status video quality: HD 1080p @ 5 Mbit/s, Standard 720p @ 2.5 Mbit/s — both keep 30 s under 25 MB. */
export function statusVideoPlan(hd: boolean, attempt = 0): VideoPlan {
  const base = hd ? { maxShortSide: 1080, maxLongSide: 1920, videoBitrate: 5_000_000 } : { maxShortSide: 720, maxLongSide: 1280, videoBitrate: 2_500_000 }
  // A second try (file still too big): Standard size at half the bitrate.
  return attempt === 0 ? base : { maxShortSide: 720, maxLongSide: 1280, videoBitrate: Math.round(1_250_000 / attempt) }
}

/** Rough size of an export (video + 128 kbit/s audio), for the preview's "≈ 12.4 MB". */
export function estimateBytes(durationMs: number, videoBitrate: number): number {
  return Math.round(((videoBitrate + 128_000) / 8) * (Math.max(0, durationMs) / 1000))
}

/** Size of the selection when the file is sent as it is (proportional to the original). */
export function selectionBytes(v: VideoSource, t: Trim): number {
  if (!v.durationMs || !v.size) return 0
  return Math.round(v.size * Math.max(0, t.endMs - t.startMs) / v.durationMs)
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 KB'
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

/** 0:07 · 1:05 · 1:02:03 (from milliseconds). */
export function formatMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Timeline position (ms) of an x offset in a strip of `width` px. */
export function msAt(x: number, width: number, durationMs: number): number {
  return clamp(width > 0 ? (x / width) * durationMs : 0, 0, Math.max(0, durationMs))
}

// ---------------------------------------------------------------- status Layout (collage)

export type CollageId = 'two-v' | 'two-h' | 'three' | 'four'
export const COLLAGES: { id: CollageId; count: number }[] = [
  { id: 'two-v', count: 2 }, { id: 'two-h', count: 2 }, { id: 'three', count: 3 }, { id: 'four', count: 4 }
]

/** Cells (fractions of the canvas) for a layout, with a `gap` (fraction of the width) between them. */
export function collageCells(id: CollageId, gap = 0.01, canvasAspect = 9 / 16): CropRect[] {
  const gx = gap, gy = gap * canvasAspect
  const half = (v: number, g: number) => (v - g) / 2
  switch (id) {
    case 'two-v': return [{ x: 0, y: 0, w: 1, h: half(1, gy) }, { x: 0, y: half(1, gy) + gy, w: 1, h: half(1, gy) }]
    case 'two-h': return [{ x: 0, y: 0, w: half(1, gx), h: 1 }, { x: half(1, gx) + gx, y: 0, w: half(1, gx), h: 1 }]
    case 'three': return [
      { x: 0, y: 0, w: 1, h: half(1, gy) },
      { x: 0, y: half(1, gy) + gy, w: half(1, gx), h: half(1, gy) },
      { x: half(1, gx) + gx, y: half(1, gy) + gy, w: half(1, gx), h: half(1, gy) }
    ]
    case 'four': return [
      { x: 0, y: 0, w: half(1, gx), h: half(1, gy) }, { x: half(1, gx) + gx, y: 0, w: half(1, gx), h: half(1, gy) },
      { x: 0, y: half(1, gy) + gy, w: half(1, gx), h: half(1, gy) }, { x: half(1, gx) + gx, y: half(1, gy) + gy, w: half(1, gx), h: half(1, gy) }
    ]
  }
}

export function collageSpec(id: CollageId, uris: string[], width = 1080, height = 1920) {
  const cells = collageCells(id, 0.01, width / height)
  return { width, height, bg: '#000000', quality: 88, cells: cells.slice(0, uris.length).map((c, i) => ({ uri: uris[i], x: round4(c.x), y: round4(c.y), w: round4(c.w), h: round4(c.h) })) }
}

// ---------------------------------------------------------------- music status

/**
 * Moving where the song starts (−5s / +5s), 3 Dec (phone): never before 0 and, once the song's length is known,
 * never past its last second (a 1-second clip could be moved to "starts at 0:05" before).
 */
export function nextSongStart(startMs: number, deltaMs: number, songMs?: number | null): number {
  const next = Math.max(0, Math.round(startMs + deltaMs))
  if (!songMs || !Number.isFinite(songMs) || songMs <= 0) return next
  return Math.min(next, Math.max(0, Math.floor((songMs - 1000) / 1000) * 1000))
}

/** Photo status with a song (3 Dec): the photo is posted as a video this long, with the song from its start point. */
export const PHOTO_SONG_MS = 15_000

/** The spec for ExiMedia.exportStill: the finished photo shown for PHOTO_SONG_MS with the song from `startMs`. */
export function photoSongSpec(photo: { uri: string; width?: number; height?: number }, music: { uri: string; startMs: number }): {
  uri: string; mimeType: string; width: number; height: number; durationMs: number; music: { uri: string; startMs: number }; videoBitrate: number
} {
  return {
    uri: photo.uri, mimeType: 'image/jpeg', width: Math.max(0, Math.round(photo.width ?? 0)), height: Math.max(0, Math.round(photo.height ?? 0)),
    durationMs: PHOTO_SONG_MS, music: { uri: music.uri, startMs: Math.max(0, Math.round(music.startMs)) }, videoBitrate: 1_000_000
  }
}

/** A music status is a 30 s (or shorter) clip of the song. */
export function musicClip(durationMs: number, startMs: number, maxMs = 30_000): Trim {
  const d = Math.max(0, durationMs)
  const len = Math.min(maxMs, d)
  const start = clamp(startMs, 0, Math.max(0, d - len))
  return { startMs: Math.round(start), endMs: Math.round(start + len) }
}

// ---------------------------------------------------------------- the whole edit of one item

/** Everything the editor changed on one photo/video. `trim: null` = the whole video. */
export type EditorDoc = { edit: EditState; trim: Trim | null; music: Music | null; removeAudio: boolean }
export const EMPTY_DOC: EditorDoc = { edit: EMPTY_EDIT, trim: null, music: null, removeAudio: false }

/** Does the file have to be re-made (anything changed)? */
export function docEdited(doc: EditorDoc | null | undefined, durationMs = 0): boolean {
  if (!doc) return false
  return hasEdits(doc.edit) || !!doc.music || doc.removeAudio || (!!doc.trim && durationMs > 0 && isTrimmed(doc.trim, durationMs))
}

/** The selection actually sent (whole video when not trimmed; never longer than `maxMs`). */
export function effectiveTrim(doc: EditorDoc, durationMs: number, maxMs: number | null): Trim {
  const t = doc.trim ?? defaultTrim(durationMs, maxMs)
  if (maxMs && t.endMs - t.startMs > maxMs) return { startMs: t.startMs, endMs: t.startMs + maxMs }
  return t
}
