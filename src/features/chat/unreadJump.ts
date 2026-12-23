/**
 * 4 Dec (owner): a chat with unread messages opens at the FIRST unread one, under an "N unread messages" line
 * (WhatsApp), instead of at the latest message. Pure — tested in test/owner-1204.test.ts.
 *
 * `listData` is the inverted list (newest first), so the oldest unread message is the one with the HIGHEST index.
 */
export function firstUnread(listData: { id: string }[], unreadIds: ReadonlySet<string>): { id: string; index: number } | null {
  if (!unreadIds.size) return null
  for (let i = listData.length - 1; i >= 0; i--) if (unreadIds.has(listData[i].id)) return { id: listData[i].id, index: i }
  return null
}

/** Only scroll when the first unread message would not already be on screen (a few at the bottom are). */
export function shouldJumpToUnread(first: { index: number } | null, hasJumpParam: boolean, visibleRows = 6): boolean {
  return !!first && !hasJumpParam && first.index >= visibleRows
}
