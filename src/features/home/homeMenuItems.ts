import type { Segment } from './homeTabs'

/**
 * 22 Dec (owner mockup): the Home ⋮ menu follows the tab. Chats keeps its menu; Status, Groups and Circle
 * get their own short menus.
 */
export type TabMenuItem =
  | 'statusPrivacy' | 'statusArchive' | 'statusSettings'
  | 'createGroup' | 'groupSettings' | 'groupInvites' | 'groupArchive'
  | 'createCircle' | 'myInvitations' | 'circleSettings' | 'circleArchive'

export function tabMenuItems(segment: Segment): TabMenuItem[] | null {
  if (segment === 'status') return ['statusPrivacy', 'statusArchive', 'statusSettings']
  // 23 Dec (owner mockup "Groups Screen – 3 Dots Menu"): Create Group, Group Settings, Group Invites (+ Archived groups).
  if (segment === 'groups') return ['createGroup', 'groupSettings', 'groupInvites', 'groupArchive']
  // 23 Dec (tester rows 1–2): My Invitations in the Circle tab's ⋮ menu. 24 Dec (owner): no Create circle in the ⋮ —
  // the "+" button on the Circles tab opens the form.
  if (segment === 'communities') return ['myInvitations', 'circleSettings', 'circleArchive']
  return null
}

/** Where each item goes (null = handled on the Home screen itself: an archived list). */
export function tabMenuRoute(item: TabMenuItem): string | null {
  switch (item) {
    case 'statusPrivacy': return '/status/privacy'
    case 'statusArchive': return '/status/archive'
    // 22 Dec (owner, decision 1 = B): each opens its own full settings page.
    case 'statusSettings': return '/settings/status'
    case 'groupSettings': return '/settings/groups'
    case 'createGroup': return '/new-group'
    case 'groupInvites': return '/group-invites'
    case 'circleSettings': return '/settings/circles'
    case 'createCircle': return '/circles?create=1'
    case 'myInvitations': return '/circle-invitations'
    default: return null
  }
}
