/**
 * 21 Dec (tester row 2): a circle's own chat (its announcement group) belongs to the Circle tab only. It used to
 * show in Chats and Groups as an ordinary group. Pure helpers, unit-tested.
 */
export function circleChatIds(circles: readonly { announcementGroupId?: string | null }[] | null | undefined): Set<string> {
  const ids = new Set<string>()
  for (const c of circles ?? []) if (c.announcementGroupId) ids.add(c.announcementGroupId.toLowerCase())
  return ids
}

/** The chat list without circle chats. Direct chats and ordinary groups are untouched. */
export function withoutCircleChats<C extends { kind: string; peerId: string }>(list: readonly C[], ids: ReadonlySet<string>): C[] {
  if (ids.size === 0) return list as C[]
  return list.filter((c) => !(c.kind === 'group' && ids.has(c.peerId.toLowerCase())))
}
