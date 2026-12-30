/**
 * The Settings tab's menu (tester rows 118–120, 23 Nov). Pure, tested in test/r1123-misc.test.ts.
 * Share & Explore, Contacts, Linked Devices and Starred Messages are no longer here:
 *  - Share & Explore (status) → the Status tab on Chats and the "+" button,
 *  - Contacts → Chats ⋮ menu and New chat,
 *  - Linked devices and Starred messages → Chats ⋮ menu (Starred also in each chat's menu).
 */
export type MoreMenuId = 'privacy' | 'notifications' | 'lists' | 'themes' | 'memory' | 'devices' | 'settings'

export interface MoreMenuEntry { id: MoreMenuId; route: string; label: string; sub: string; icon: string }

export const MORE_MENU: readonly MoreMenuEntry[] = [
  { id: 'privacy', route: '/privacy', label: 'privacy.title', sub: 'more.privacy.sub', icon: 'shield-checkmark' },
  // Its own entry (2 Dec): alerts, sounds and ringtones were buried in Settings → Settings.
  { id: 'notifications', route: '/settings/notifications', label: 'more.notifications', sub: 'more.notifications.sub', icon: 'notifications' },
  { id: 'lists', route: '/lists', label: 'more.lists', sub: 'more.lists.sub', icon: 'list' },
  { id: 'themes', route: '/settings/appearance', label: 'more.themes', sub: 'more.themes.sub', icon: 'color-palette' },
  { id: 'memory', route: '/settings/memory', label: 'more.memory', sub: 'more.memory.sub', icon: 'sparkles' },
  { id: 'devices', route: '/settings/devices', label: 'more.devices', sub: 'more.devices.sub', icon: 'phone-portrait' },
  // 6 Dec: was "Settings" inside the Settings screen (Settings → Settings); now says what it holds.
  { id: 'settings', route: '/settings', label: 'more.allSettings', sub: 'more.settings.sub', icon: 'settings' }
]

/** Routes that must NOT appear in the Settings tab menu any more. */
export const REMOVED_FROM_MORE = ['/status', '/contacts', '/settings/linked-devices', '/starred'] as const
