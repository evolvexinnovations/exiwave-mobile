/**
 * 6 Dec (owner list: swipes): when a drag counts. A row swipe is horizontal (clearly more sideways than up/down,
 * so lists still scroll); it acts past `threshold`. The incoming-call handle acts when dragged up (answer) or down
 * (decline) past `threshold`. Pure (tested in test/owner-1206.test.ts).
 */
export const ROW_SWIPE_AT = 80
export const ANSWER_SWIPE_AT = 90

export function isHorizontalSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 2
}
export function rowSwipeAction(dx: number, threshold = ROW_SWIPE_AT): 'right' | 'left' | null {
  return dx >= threshold ? 'right' : dx <= -threshold ? 'left' : null
}
export function answerSwipeAction(dy: number, threshold = ANSWER_SWIPE_AT): 'answer' | 'decline' | null {
  return dy <= -threshold ? 'answer' : dy >= threshold ? 'decline' : null
}
