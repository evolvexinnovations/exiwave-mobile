import type { Wallpaper, PatternId } from './wallpaper'

// Kept here (no file / native imports) so it can be unit-tested. Mirrors the ids in wallpaper.ts.
const GRADIENT_IDS = ['dawn', 'ocean', 'aurora', 'sunset', 'lavender', 'deepsea', 'ember', 'moss']
const PATTERN_IDS: PatternId[] = ['dots', 'lines', 'chevrons', 'circles', 'grid', 'waves']

const HEX = /^#[0-9a-fA-F]{6}$/
const num = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined)
/**
 * A wallpaper received from the other person, checked field by field (it is their data): only known kinds, known
 * gradient / pattern ids, real colours and bounded numbers. A photo comes back with an empty `uri` (set after download).
 */
export function sharedWallpaperFrom(raw: Record<string, unknown>): Wallpaper | null {
  switch (raw.kind) {
    case 'color': return typeof raw.color === 'string' && HEX.test(raw.color) ? { kind: 'color', color: raw.color } : null
    case 'gradient': return GRADIENT_IDS.includes(raw.id as string) ? { kind: 'gradient', id: raw.id as string } : null
    case 'pattern': return PATTERN_IDS.includes(raw.id as PatternId) && typeof raw.tint === 'string' && HEX.test(raw.tint) ? { kind: 'pattern', id: raw.id as PatternId, tint: raw.tint } : null
    case 'photo': return { kind: 'photo', uri: '', dim: num(raw.dim, 0, 0.7) ?? 0, iw: num(raw.iw, 1, 20000), ih: num(raw.ih, 1, 20000), zoom: num(raw.zoom, 1, 4), cx: num(raw.cx, 0, 1), cy: num(raw.cy, 0, 1) }
    default: return null
  }
}

