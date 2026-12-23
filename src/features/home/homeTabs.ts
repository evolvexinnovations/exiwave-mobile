// Pure (no React Native): the home screen's top tabs and how a horizontal swipe moves between them.

export type Segment = 'chats' | 'status' | 'groups' | 'communities'

/** Order of the top tabs, left to right. 22 Dec (owner): Chats · Groups · Circles · Status — each its own kind. */
export const SEGMENT_ORDER: readonly Segment[] = ['chats', 'groups', 'communities', 'status']

/**
 * 22 Dec (owner): which list a chat shows in. Chats = one-to-one only, Groups = groups only (circles have their own
 * tab and never show in either). Search, Mentions and the user's own lists still look across everything.
 */
export function showsInSegment(kind: string, segment: Segment, filter: string, searching: boolean): boolean {
  if (searching || filter === 'Mentions' || filter.startsWith('list:')) return true
  if (segment === 'chats') return kind !== 'group'
  if (segment === 'groups') return kind === 'group'
  return true
}

/** The tab a swipe lands on: dir -1 = swipe left (next tab), +1 = swipe right (previous). Null at either end. */
export function segmentAfterSwipe(current: Segment, dir: -1 | 1, order: readonly Segment[] = SEGMENT_ORDER): Segment | null {
  const i = order.indexOf(current)
  if (i === -1) return null
  const j = dir === -1 ? i + 1 : i - 1
  return j >= 0 && j < order.length ? order[j] : null
}

/**
 * Should the home screen take over this touch as a horizontal tab swipe? Only a clearly sideways
 * move (at least 14 px, and twice as much sideways as up/down), so vertical list scrolling, taps
 * and long presses keep working exactly as before.
 */
export function isHorizontalSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 2
}

/**
 * When the finger lifts: switch tabs if the swipe went far enough (a quarter of the screen) or was a
 * quick flick. Returns the direction (-1 next, +1 previous) or 0 to snap back.
 */
export function swipeOutcome(dx: number, vx: number, width: number): -1 | 0 | 1 {
  const far = Math.abs(dx) > Math.max(60, width * 0.25)
  const flick = Math.abs(vx) > 0.5 && Math.abs(dx) > 30
  if (!far && !flick) return 0
  return dx < 0 ? -1 : 1
}

/** Drag offset shown while swiping: follows the finger, but with resistance past the first/last tab. */
export function dragOffset(dx: number, current: Segment, order: readonly Segment[] = SEGMENT_ORDER): number {
  const atEdge = segmentAfterSwipe(current, dx < 0 ? -1 : 1, order) === null
  return atEdge ? dx * 0.2 : dx
}
