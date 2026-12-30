import { create } from 'zustand'

/**
 * 14 Dec (owner): the bottom bar is Home · Calls · Mentions · Unknown. Mentions and Unknown are the home chat list
 * filtered (no second copy of the home screen), so the bar just says which one is showing.
 */
export type HomeTab = 'home' | 'mentions' | 'unknown'

export const useHomeTab = create<{ tab: HomeTab; unreadMentions: number; unreadUnknown: number; mentionsByKey: Record<string, number>; setTab: (t: HomeTab) => void }>((set) => ({
  tab: 'home',
  unreadMentions: 0,
  unreadUnknown: 0,
  /** 17 Dec (tester TC17): unread @mentions of me per chat, for the purple @ beside that chat in the list. */
  mentionsByKey: {},
  setTab: (tab) => set({ tab })
}))

/** Which chat-list filter a bottom tab means (null = the normal home screen). */
export function fixedFilterFor(tab: HomeTab): 'Mentions' | 'Unknown' | null {
  return tab === 'mentions' ? 'Mentions' : tab === 'unknown' ? 'Unknown' : null
}

/**
 * The bottom bar, in order. Games and Exi moved to floating buttons on Home.
 * 17 Dec (tester TC16): Mentions left the bar — a mention now shows as a purple @ with its count beside that chat
 * in the list (like WhatsApp).
 */
/* 17 Dec (tester TC19–TC23): Home · Calls · Channels · Settings. Unknown is a filter chip beside Favorites on Home;
   Channels (out of the Status tab) and Settings (out of the ⋮ menu) are tabs of their own. */
export const BOTTOM_TABS = [
  { key: 'home', route: 'index', icon: 'home', iconOutline: 'home-outline' },
  { key: 'calls', route: 'calls', icon: 'call', iconOutline: 'call-outline' },
  { key: 'channels', route: 'updates', icon: 'radio', iconOutline: 'radio-outline' },
  { key: 'settings', route: 'more', icon: 'settings', iconOutline: 'settings-outline' }
] as const

/** The @ badge beside a chat: null = none, else the exact number of unread mentions (17 Dec TC18: no cap). */
export function mentionBadge(count: number | undefined): string | null {
  if (!count || count <= 0) return null
  return String(Math.floor(count))
}

/** Is this bottom tab the one showing? */
export function bottomTabActive(key: (typeof BOTTOM_TABS)[number]['key'], routeName: string, homeTab: HomeTab): boolean {
  if (key === 'home') return routeName === 'index'
  void homeTab
  return BOTTOM_TABS.some((b) => b.key === key && b.route === routeName)
}

/**
 * 28 Dec (tester row 2): opening a group from a notification and pressing Back must land on the Groups tab (Circles
 * for a circle's own chat), not Chats. The home screen stays mounted under the chat, so it follows this request.
 */
export type SegmentRequest = 'chats' | 'groups' | 'communities' | 'status'
export const useSegmentRequest = create<{ want: SegmentRequest | null; request: (s: SegmentRequest) => void; clear: () => void }>((set) => ({
  want: null,
  request: (want) => set({ want }),
  clear: () => set({ want: null })
}))
/** Which home tab a chat belongs to (circle chat ids from Circles). */
export function segmentForChat(kind: 'direct' | 'group', id: string, circleChatIds: readonly string[]): SegmentRequest {
  if (kind === 'direct') return 'chats'
  return circleChatIds.some((c) => c.toLowerCase() === id.toLowerCase()) ? 'communities' : 'groups'
}
