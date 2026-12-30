// Pure keyboard geometry (no React Native imports) so it can be unit-tested under node.

/**
 * How much of a view the on-screen keyboard covers, in px. Pure so it can be unit-tested.
 * `viewBottom` is the view's bottom edge and `keyboardTop` the keyboard's top edge, both in window coords.
 */
export function keyboardOverlap(viewBottom: number, keyboardTop: number): number {
  if (!Number.isFinite(viewBottom) || !Number.isFinite(keyboardTop)) return 0
  return Math.max(0, Math.round(viewBottom - keyboardTop))
}

/**
 * How far to scroll so a focused field sits `margin` above the keyboard (0 when it's already visible).
 * All values in window pixels. Pure (21 Dec, tester row 7).
 */
export function scrollToReveal(a: { fieldTop: number; fieldHeight: number; windowHeight: number; keyboard: number; margin?: number }): number {
  const visibleBottom = a.windowHeight - Math.max(0, a.keyboard) - (a.margin ?? 16)
  const fieldBottom = a.fieldTop + a.fieldHeight
  return fieldBottom > visibleBottom ? Math.ceil(fieldBottom - visibleBottom) : 0
}
