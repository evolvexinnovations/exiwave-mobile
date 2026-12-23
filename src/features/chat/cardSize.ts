/**
 * Width of a media card inside a chat bubble (YouTube / Instagram). The card gets a real width so its picture
 * height is known up front: with only `aspectRatio` inside a bubble that sizes itself to its content, Android
 * measured the bubble before the card's width was settled, and the card's footer and the message text spilled
 * below the bubble on top of the next message (seen on the phone, 6 Dec).
 */
export function bubbleCardWidth(windowWidth: number): number {
  // bubble is at most 82% of the screen, minus its own padding (2 × 10) and the list's side padding (2 × 12)
  return Math.round(Math.max(220, Math.min(windowWidth * 0.82 - 44, 340)))
}
