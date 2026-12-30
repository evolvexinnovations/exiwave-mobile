/**
 * Communities tab (6 Dec redesign, WhatsApp-style): each community is a block — its header, its
 * Announcements row, then a few of its groups (the ones I'm in first) and "View all" for the rest.
 */
export const GROUPS_IN_BLOCK = 3

export interface BlockGroup { groupId: string; name: string; member: boolean; memberCount: number; addedAt: string }

/** Groups I'm in first (newest added first), then the others; the announcement group is its own row, not here. */
export function blockGroups<G extends BlockGroup>(groups: readonly G[] | null | undefined, announcementGroupId?: string | null): { shown: G[]; more: number } {
  const ann = (announcementGroupId ?? '').toLowerCase()
  const list = (groups ?? []).filter((g) => g.groupId.toLowerCase() !== ann)
  const sorted = [...list].sort((a, b) => Number(b.member) - Number(a.member) || b.addedAt.localeCompare(a.addedAt))
  return { shown: sorted.slice(0, GROUPS_IN_BLOCK), more: Math.max(0, sorted.length - GROUPS_IN_BLOCK) }
}

/** Where tapping a group row goes: my groups open their chat; others open the community's Groups tab to join. */
export function groupRowTarget(g: Pick<BlockGroup, 'groupId' | 'member'>, communityId: string):
  { pathname: '/chat/[id]'; params: { id: string; kind: 'group' } } | { pathname: '/circle/[id]'; params: { id: string; tab: 'groups' } } {
  return g.member
    ? { pathname: '/chat/[id]', params: { id: g.groupId, kind: 'group' } }
    : { pathname: '/circle/[id]', params: { id: communityId, tab: 'groups' } }
}
