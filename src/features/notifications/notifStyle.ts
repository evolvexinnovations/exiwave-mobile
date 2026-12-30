/**
 * Notification preferences (Settings → Notifications): vibration, pop-up, lock screen and app icon badge.
 * Pure; unit-tested in test/notif-style.test.ts.
 *
 * Android fixes a channel's vibration / importance / lock-screen visibility / badge when the channel is
 * created — an app can't change them later. So a non-default choice uses its own channel per chat channel
 * ("messages-v2-nv…"), created by the app; with everything on (the default) the original channels are used
 * unchanged, which is also what the server names in its pushes. The native push handler swaps a push's
 * channel for the styled one (MessagePush.restyle), and local notifications use styledChannel() directly.
 * Call and alarm channels are not affected (calls have their own ringtone / vibration settings).
 */

export type NotifStyle = { vibrate: boolean; popup: boolean; lockScreen: boolean; badge: boolean }

export const DEFAULT_NOTIF_STYLE: NotifStyle = { vibrate: true, popup: true, lockScreen: true, badge: true }

/** Channels that follow these preferences (ids as in core/push/push.ts CHANNELS). */
export const STYLED_BASES = ['messages-v2', 'groups-v2', 'communities-v2', 'default'] as const

export function isDefaultStyle(s: NotifStyle): boolean {
  return s.vibrate && s.popup && s.lockScreen && s.badge
}

/** "" for the default style, else "s" + vibrate/pop-up/lock-screen/badge as 1/0 (e.g. "s0111" = no vibration). */
export function styleSuffix(s: NotifStyle): string {
  if (isDefaultStyle(s)) return ''
  return `s${s.vibrate ? 1 : 0}${s.popup ? 1 : 0}${s.lockScreen ? 1 : 0}${s.badge ? 1 : 0}`
}

/** The channel to post on for this base channel and style. Unknown channels (calls, alarms, custom tones) are unchanged. */
export function styledChannel(base: string, s: NotifStyle): string {
  if (!(STYLED_BASES as readonly string[]).includes(base)) return base
  const suffix = styleSuffix(s)
  return suffix ? `${base}-${suffix}` : base
}

/** Is `id` a styled variant of one of the styled channels (so it can be removed when the style changes)? */
export function isStyledVariant(id: string): boolean {
  return STYLED_BASES.some((b) => id.startsWith(b + '-s') && /-s[01]{4}$/.test(id))
}

/** Channel settings for a style (importance: HIGH pops up on screen; DEFAULT only shows in the shade, with sound). */
export function channelSettingsFor(s: NotifStyle, baseImportance: 'HIGH' | 'DEFAULT'): { enableVibrate: boolean; importance: 'HIGH' | 'DEFAULT'; lockscreen: 'PUBLIC' | 'SECRET'; showBadge: boolean } {
  return {
    enableVibrate: s.vibrate,
    importance: s.popup ? baseImportance : 'DEFAULT',
    lockscreen: s.lockScreen ? 'PUBLIC' : 'SECRET',
    showBadge: s.badge
  }
}

/** Foreground (app open) behaviour for a chat notification. */
export function foregroundBehaviour(s: NotifStyle): { shouldShowBanner: boolean; shouldSetBadge: boolean } {
  return { shouldShowBanner: s.popup, shouldSetBadge: s.badge }
}

/** Number to put on the launcher icon. */
export function badgeCount(unread: number, s: NotifStyle): number {
  return s.badge ? Math.max(0, unread) : 0
}

/** Settings → Notifications categories (server preference key; mockup order, Calls kept so it can still be turned off). */
export type NotifCategory = 'messages' | 'groups' | 'calls' | 'status' | 'circles' | 'reminders' | 'security'
export const NOTIF_CATEGORIES: readonly NotifCategory[] = ['messages', 'groups', 'calls', 'status', 'circles', 'reminders', 'security']
export function isNotifCategory(v: unknown): v is NotifCategory {
  return typeof v === 'string' && (NOTIF_CATEGORIES as readonly string[]).includes(v)
}
