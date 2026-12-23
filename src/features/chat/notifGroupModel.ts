/**
 * 11 Dec (owner): "when there are multiple messages it should show the count instead of showering
 * notifications" and "user should configure" what shows. One notification per chat; pure so it's unit-tested.
 */
export type NotifContent = 'full' | 'name' | 'none'
export const NOTIF_CONTENTS: NotifContent[] = ['full', 'name', 'none']

/** The id of a chat's notification - the server gives its closed-app push the same Android tag (ExpoPushProvider.chatTag). */
export function chatNotificationId(key: string): string { return `chat:${key.toLowerCase()}` }

/** Older app versions only had the on/off "Show message preview" switch. */
export function contentOf(p: { notificationContent?: NotifContent; notificationPreview: boolean }): NotifContent {
  return p.notificationContent ?? (p.notificationPreview ? 'full' : 'name')
}

export const serverLevel = (c: NotifContent): 'FULL' | 'NAME' | 'NONE' => (c === 'full' ? 'FULL' : c === 'name' ? 'NAME' : 'NONE')

type Words = { one: string; count: string; titleCount: string }

/**
 * Title and text of a chat's notification.
 * - full: "Exi Stars (3 messages)" + the latest lines (newest last, at most 5)
 * - name: "Exi Stars" + "3 new messages"
 * - none (or a locked chat): "ExiWave" + "3 new messages"
 * `head` is an @mention line ("Swetha mentioned you") that leads the text when present.
 */
export function chatNotification(o: { content: NotifContent; locked: boolean; name: string; count: number; lines: string[]; head?: string | null }, w: Words): { title: string; body: string } {
  const n = Math.max(1, o.count)
  const countText = n > 1 ? w.count.replace('{n}', String(n)) : w.one
  const content: NotifContent = o.locked ? 'none' : o.content
  if (content === 'none') return { title: 'ExiWave', body: countText }
  const title = n > 1 ? w.titleCount.replace('{name}', o.name).replace('{n}', String(n)) : o.name
  if (content === 'name') return { title: o.name, body: o.head ? `${o.head} · ${countText}` : countText }
  const lines = o.lines.slice(-5)
  const body = [o.head, ...lines].filter(Boolean).join('\n') || countText
  return { title, body }
}
