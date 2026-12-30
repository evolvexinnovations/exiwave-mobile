/**
 * Keeps a chat opened at its latest message.
 *
 * The list renders in batches and pictures/GIFs grow after they load, so one scroll-to-end on the
 * first layout used to land in the middle (e.g. on an older GIF) and then stop following, because
 * the intermediate scroll positions looked like "the user scrolled up". While the chat is settling
 * (just opened, the person hasn't touched the list) every size change pins it to the end again;
 * after that it only follows when the person is already at the bottom.
 */
export const SETTLE_MS = 2500
export const NEAR_BOTTOM_PX = 80

export class BottomPin {
  private settleUntil: number
  private touched = false
  private bottom = true
  constructor(now: number) { this.settleUntil = now + SETTLE_MS }

  get atBottom(): boolean { return this.bottom }
  /** Still settling right after opening (and the person hasn't scrolled themselves). */
  settling(now: number): boolean { return !this.touched && now < this.settleUntil }
  /** The person started dragging the list: from now on only their position counts. */
  userDrag(): void { this.touched = true; this.settleUntil = 0 }
  /** A scroll event: `distance` = pixels between the visible bottom and the end of the list. */
  onScroll(distance: number, now: number): void {
    if (this.settling(now)) return // programmatic jumps while settling must not unpin it
    this.bottom = distance < NEAR_BOTTOM_PX
  }
  /** Content or list size changed: scroll to the end? */
  shouldStick(now: number): boolean { return this.settling(now) || this.bottom }
  /** Sent a message: always back to the end. */
  toEnd(): void { this.bottom = true }
  /** Jumped to an older message (reply quote, search): stop following the end. */
  jumpedAway(): void { this.bottom = false; this.touched = true; this.settleUntil = 0 }
}
