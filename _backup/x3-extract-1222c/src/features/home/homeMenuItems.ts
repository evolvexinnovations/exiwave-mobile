import type { Segment } from './homeTabs'

/**
 * 22 Dec (owner mockup): the Home ⋮ menu follows the tab. Chats keeps its menu; Status, Groups and Circle
 * get their own short menus.
 */
export type TabMenuItem =
  | 'statusPrivacy' | 'statusArchive' | 'statusSettings'
  | 'groupSettings' | 'groupArchive'
  | 'circleSettings' | 'circleArchive'

export function tabMenuItems(segment: Segment): TabMenuItem[] | null {
  if (segment === 'status') return ['statusPrivacy', 'statusArchive', 'statusSettings']
  if (segment === 'groups') return ['groupSettings', 'groupArchive']
  if (segment === 'communities') return ['circleSettings', 'circleArchive']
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
    case 'circleSettings': return '/settings/circles'
    default: return null
  }
}
