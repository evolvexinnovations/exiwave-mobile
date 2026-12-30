// Pure (no React Native): the floating self-preview of a video call (TC-293).
//
// The other person's video fills the screen; mine floats in a small rounded window, top right by default, out of
// the way of the name/status and the controls. It can be dragged and settles in the nearest corner.

export type Corner = 'tl' | 'tr' | 'bl' | 'br'
export interface PreviewBox { w: number; h: number }
export interface Area { w: number; h: number; top: number; bottom: number; margin: number }

/** Size of my preview: smaller when a shared screen takes the middle, and never more than a third of the width. */
export function previewSize(areaW: number, small: boolean): PreviewBox {
  const w = Math.round(Math.min(small ? 84 : 108, Math.max(64, areaW / 3)))
  return { w, h: Math.round(w * (small ? 120 / 84 : 150 / 108)) }
}

/** Top-left position of the preview in a corner of the area. */
export function cornerPos(c: Corner, box: PreviewBox, a: Area): { x: number; y: number } {
  const x = c === 'tl' || c === 'bl' ? a.margin : Math.max(a.margin, a.w - box.w - a.margin)
  const y = c === 'tl' || c === 'tr' ? a.top : Math.max(a.top, a.h - box.h - a.bottom)
  return { x, y }
}

/** Where a dragged preview settles: the corner nearest to its centre. */
export function nearestCorner(x: number, y: number, box: PreviewBox, a: Area): Corner {
  const left = x + box.w / 2 < a.w / 2
  const top = y + box.h / 2 < (a.top + a.h - a.bottom) / 2
  return top ? (left ? 'tl' : 'tr') : (left ? 'bl' : 'br')
}

/** A touch that barely moved is a tap (switch camera), not a drag. */
export function isTap(dx: number, dy: number): boolean {
  return Math.abs(dx) < 6 && Math.abs(dy) < 6
}

/**
 * Which layout a group or link call uses: with exactly one other person, the same as a 1:1 video call (their
 * video full screen, mine floating) — also while waiting for them; three or more people get tiles. The other person is never this phone's own identity.
 */
export function callLayout(participants: readonly string[], myId: string | null): { kind: 'oneToOne'; other: string | null } | { kind: 'tiles'; others: string[] } {
  const others = [...new Set(participants)].filter((id) => !!id && id !== myId)
  // Nobody else yet (a link call waiting for the other person): the same screen, with my camera floating —
  // never my video alone in a half-screen tile.
  if (others.length <= 1) return { kind: 'oneToOne', other: others[0] ?? null }
  return { kind: 'tiles', others }
}

/**
 * TC-295: how a full-screen remote video is scaled. ExiWave is portrait-only, so the other person's video is
 * "cover" (fills the screen, no distortion) when its orientation matches the screen, and "contain" (whole picture,
 * bars on two sides, no distortion) when they hold their phone the other way — instead of cropping away most of a
 * landscape picture. Unknown size: cover.
 */
export function videoFit(src: { width?: number; height?: number } | null | undefined, view: { width: number; height: number }): 'cover' | 'contain' {
  const w = src?.width ?? 0, h = src?.height ?? 0
  if (!(w > 0 && h > 0) || !(view.width > 0 && view.height > 0)) return 'cover'
  const srcLandscape = w > h * 1.1
  const srcPortrait = h > w * 1.1
  const viewLandscape = view.width > view.height
  if (srcLandscape && !viewLandscape) return 'contain'
  if (srcPortrait && viewLandscape) return 'contain'
  return 'cover'
}
