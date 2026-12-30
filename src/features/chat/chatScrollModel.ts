/**
 * Where a chat opens (QA TC-141, 30 Nov).
 *
 * Root cause of "reopening a chat starts near an older GIF and then scrolls through the conversation":
 * the message list was a normal top-to-bottom list. It renders the OLDEST messages first and in batches;
 * the app then called scrollToEnd() after every batch and again whenever a picture/GIF finished loading
 * and grew. A scroll-to-end on a partly rendered list lands on an estimated offset (often on a GIF in the
 * middle) and every later size change moved it again — visible as a jump and a run through the history.
 *
 * Fix: the list is INVERTED (as chat apps do): item 0 is the newest message and is drawn at the bottom
 * first. The chat opens at the latest message with no scrolling at all, and media growing above the
 * visible area can't move it. These helpers convert between the chronological order (oldest → newest,
 * what the rest of the app uses) and the list order (newest → oldest).
 *
 * Reopening after the person had scrolled up: the id of the message they were looking at is remembered
 * per conversation (this app run) and the list opens on that message instead — by id, never by a pixel
 * offset, so new messages, GIF heights or deleted messages can't shift it onto the wrong one.
 */

/** List index (newest = 0) of the message at chronological index `chrono`. */
export function listIndexOf(length: number, chrono: number): number {
  if (chrono < 0 || chrono >= length) return -1
  return length - 1 - chrono
}

/** In the inverted list, the message shown just ABOVE item `index` (the chronologically previous one). */
export function previousOf<T>(listData: readonly T[], index: number): T | undefined {
  return listData[index + 1]
}

/** How far the person is from the latest message: in an inverted list that is simply the scroll offset. */
export function distanceFromLatest(contentOffsetY: number): number {
  return Math.max(0, contentOffsetY)
}

/** Within this many px of the latest message counts as "at the latest" (new messages keep it in view). */
export const AT_LATEST_PX = 80

export type ChatAnchor = { messageId: string; at: number }
const anchors = new Map<string, ChatAnchor>()
/** Forget anchors after this long: an old position is no longer what the person expects. */
export const ANCHOR_TTL_MS = 30 * 60_000

/** Remember where the person was when leaving the chat. null / at latest = open at the latest next time. */
export function rememberAnchor(convKey: string, messageId: string | null, atLatest: boolean, now: number): void {
  if (atLatest || !messageId) { anchors.delete(convKey); return }
  anchors.set(convKey, { messageId, at: now })
}

/**
 * Where to open: 'latest', or the list index of the remembered message. A message that no longer exists
 * (deleted, expired) or an old anchor → the latest message.
 */
export function openingPosition(convKey: string, listIds: readonly string[], now: number): { kind: 'latest' } | { kind: 'anchor'; index: number; messageId: string } {
  const a = anchors.get(convKey)
  if (!a) return { kind: 'latest' }
  if (now - a.at > ANCHOR_TTL_MS) { anchors.delete(convKey); return { kind: 'latest' } }
  const index = listIds.indexOf(a.messageId)
  if (index <= 0) return { kind: 'latest' }
  return { kind: 'anchor', index, messageId: a.messageId }
}

/** The message to remember from what is on screen: the middle one of the visible messages. */
export function anchorFromVisible(visibleIds: readonly string[]): string | null {
  if (!visibleIds.length) return null
  return visibleIds[Math.floor((visibleIds.length - 1) / 2)]
}

/** Tests only. */
export function __clearAnchors(): void { anchors.clear() }

/**
 * Height for the message long-press menu's list (phone, 2 Dec: "Delete" hid under the navigation bar). Leaves
 * room for the reaction row (~90), handle/padding (~60) and the pinned Delete row (~50) above the system bars; never taller than 470.
 */
export function actionListMaxHeight(windowHeight: number, systemBars: number): number {
  return Math.max(220, Math.min(470, windowHeight - systemBars - 200 - 0.2 * windowHeight))
}
