/**
 * 21 Dec (owner's reference Chats screen): the chat list in three parts — Pinned, Recent Chats, Groups — each with
 * a small header. Only for the plain list (Chats tab, "All", no search); everything else stays one list. Pure.
 */
export type ChatSection = 'pinned' | 'recent' | 'groups'
export type SectionItem<C> = { kind: 'header'; key: string; section: ChatSection } | { kind: 'chat'; key: string; conv: C }

export function chatSections<C extends { key: string; kind: string }>(list: readonly C[], pinned: readonly string[]): SectionItem<C>[] {
  const pin = list.filter((c) => pinned.includes(c.key))
  const direct = list.filter((c) => !pinned.includes(c.key) && c.kind !== 'group')
  const groups = list.filter((c) => !pinned.includes(c.key) && c.kind === 'group')
  const out: SectionItem<C>[] = []
  // 28 Dec (owner: "remove recent chats name in chats"): one-to-one chats follow without a "Recent Chats" heading.
  const add = (section: ChatSection, items: C[]) => {
    if (!items.length) return
    if (section !== 'recent') out.push({ kind: 'header', key: `h:${section}`, section })
    for (const c of items) out.push({ kind: 'chat', key: c.key, conv: c })
  }
  add('pinned', pin); add('recent', direct); add('groups', groups)
  return out
}
