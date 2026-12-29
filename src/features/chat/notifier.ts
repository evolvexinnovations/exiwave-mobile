import * as Notifications from 'expo-notifications'
import { trayKeyOf } from './trayModel'
import { notificationSenderName } from '../../core/push/senderName'
import { useGroupDirectory } from '../home/groupDirectory'
import { AppState, Platform } from 'react-native'
import { queryClient } from '../../core/query'
import { usersApi } from '../../modules/users'
import { groupsApi } from '../../modules/groups'
import type { ContactView, GroupView, PublicProfile } from '../../modules/types'
import { CHANNELS } from '../../core/push/push'
import { styledChannel, badgeCount } from '../notifications/notifStyle'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import type { ChatMessage } from './messageStore'
import { isMuted, useChatPrefs } from './chatPrefs'
import { plainText } from './formatting'
import { richPreview } from './richKinds'
import { playReceivedTone } from './chatTones'
import { r8Now } from '../../core/i18n/extra/round8chat'
import { CHAT_CATEGORY, ACTION_REPLY, ACTION_READ } from './round8Model'
import { rListNow } from '../../core/i18n/extra/r1116List'
import { reactionNotice } from '../home/listModel'
import { mentionOf } from './r1123Model'
import { rChat23Now } from '../../core/i18n/extra/r1123Chat'
import { channelFor, ensureChannel } from '../contacts/contactNotify'
import { rConNow } from '../../core/i18n/extra/r1123Contacts'
import { notif1211Now } from '../../core/i18n/extra/notif1211'
import { chatNotification, chatNotificationId, contentOf, type NotifContent } from './notifGroupModel'

/**
 * Local notifications for messages that arrive over the realtime socket.
 *
 * Why this exists: the backend does NOT push to a device whose socket is online (it already got the
 * frame), and it can't show message text anyway (E2E — it only ever sees ciphertext). So whenever the
 * app itself receives and decrypts a message for a chat that is not on screen, it raises the
 * notification here: heads-up banner in-app, the notification shade, lock screen, launcher badge,
 * and the per-kind sound (personal / group / community channels — same ids the backend uses).
 *
 * Dedupe with real pushes: a remote push for the same envelope may already be showing (socket was
 * down, then reconnected and synced). We key local notifications by envelopeId and skip any envelope
 * that a presented remote notification already carries.
 */
const shownByKey = new Map<string, Set<string>>() // conversationKey -> notification ids shown
const seenRemote = new Set<string>()               // envelopeIds that arrived as a real push

Notifications.addNotificationReceivedListener((n) => {
  const d = n.request.content.data as { envelopeId?: string } | undefined
  if (d?.envelopeId) seenRemote.add(d.envelopeId)
})

/** A remote push already shows (or is about to show) this message: don't raise a local copy after a sync. */
export function markShownByPush(envelopeId: string): void {
  seenRemote.add(envelopeId)
}

/** envelopeId → the identifier of the notification showing it (server push or our own). */
async function presentedByEnvelope(): Promise<Map<string, { id: string; local: boolean }>> {
  const out = new Map<string, { id: string; local: boolean }>()
  try {
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      const env = (n.request.content.data as { envelopeId?: string } | undefined)?.envelopeId
      if (!env) continue
      // Our own notifications use the envelope id as their identifier; a server push has another one.
      out.set(env, { id: n.request.identifier, local: n.request.identifier === env })
    }
  } catch { /* nothing presented / not available */ }
  return out
}

async function senderLabel(userId: string): Promise<string> {
  // Your saved alias → the name in your phone's contacts → their number (never the number when a name exists).
  return notificationSenderName(userId, 'ExiWave user')
}

async function groupLabel(groupId: string): Promise<string> {
  try {
    const g = await queryClient.fetchQuery({ queryKey: ['group', groupId], queryFn: () => groupsApi.get(groupId), staleTime: 10 * 60_000 })
    return (g as GroupView).name || useGroupDirectory.getState().groups[groupId]?.name || 'Group'
  } catch { return useGroupDirectory.getState().groups[groupId]?.name || 'Group' }
}

export function previewOf(m: ChatMessage): string {
  if (m.undecryptable) return '🔒 Message (couldn’t decrypt)'
  if (m.deleted) return 'This message was deleted'
  const b = m.body
  const rich = richPreview(b)
  if (rich) return rich
  if (b.text) return plainText(b.text)
  const mime = b.mimeType ?? ''
  if (b.videoNote && mime.startsWith('video/')) return r8Now('r8.vn.preview')
  if (b.durationMs && mime.startsWith('audio/')) return '🎤 Voice message'
  if (mime.startsWith('image/')) return '📷 Photo'
  if (mime.startsWith('video/')) return '🎥 Video'
  if (mime.startsWith('audio/')) return '🎵 Audio'
  if (b.transferId) return `📎 ${b.fileName ?? 'File'}`
  return 'New message'
}

function myMessageIds(key: string): Set<string> {
  try {
    const { useMessageStore } = require('./messageStore') as typeof import('./messageStore') // eslint-disable-line @typescript-eslint/no-require-imports
    return new Set((useMessageStore.getState().byConversation[key] ?? []).filter((m) => m.fromMe).map((m) => m.id))
  } catch { return new Set() }
}

/** Call after a sync merged new messages. `openKey` = conversation currently on screen (none while backgrounded). */
/**
 * An immediate notification on the given Android channel. expo-notifications takes the channel of a local
 * notification from its trigger ({ channelId }); a channelId inside `content` is ignored on Android.
 */
export function immediate(channelId: string | null | undefined): { channelId: string } | null {
  return Platform.OS === 'android' && channelId ? { channelId } : null
}

export async function notifyIncoming(additions: Record<string, ChatMessage[]>, openKey: string | null, myId: string | null): Promise<void> {
  const foreground = AppState.currentState === 'active'
  const presentedMap = await presentedByEnvelope()
  const content = contentOf(useAppPrefs.getState())
  for (const [key, msgs] of Object.entries(additions)) {
    // On screen right now → the chat shows it; no banner (the chat itself marks it read) — just the
    // in-chat "ding" for messages from others, like WhatsApp's conversation tone.
    if (foreground && key === openKey) {
      if (!isMuted(key) && msgs.some((m) => !m.fromMe && m.senderId !== myId)) playReceivedTone()
      continue
    }
    // Muted chat: no banner, no sound (badge still counts it) — except when someone @mentions you or
    // replies to your message, which WhatsApp still notifies.
    const muted = isMuted(key)
    const forMe = (m: ChatMessage) => !!myId && (!!m.body.mentions?.includes(myId) || !!m.body.mentionAll || (!!m.body.replyTo && myMessageIds(key).has(m.body.replyTo.id)))
    const [kind, id] = key.split(':') as ['direct' | 'group', string]
    const locked0 = useChatPrefs.getState().locked.includes(key)
    // TC-287: the server's banner can only say "New message" (end-to-end encryption). Once this phone has the
    // message decrypted and previews are on, the server's banner is REPLACED by one with the text — same place in
    // the shade, no second notification. Previews off (or a locked chat): the server's banner stays as it is.
    // 11 Dec: every new message joins the chat's single notification, which also replaces the server's banner.
    void locked0
    // 28 Dec: one this phone can't read yet isn't shown anywhere - the server's "New message" banner for it goes too.
    const unreadable = msgs.filter((m) => m.undecryptable && m.envelopeId).map((m) => m.envelopeId!)
    if (unreadable.length) await dismissPushedFor(unreadable)
    const incoming = msgs.filter((m) => !m.fromMe && !m.undecryptable && m.senderId !== myId && m.envelopeId && (!muted || forMe(m)))
    if (incoming.length === 0) continue
    const name = kind === 'group' ? await groupLabel(id) : await senderLabel(id)
    // Per-contact tone / vibration (row 50, 23 Nov): a custom combination gets its own Android channel.
    const spec = channelFor(key)
    await ensureChannel(spec, rConNow('rcon.nt.channel'))
    const channelId = spec.custom ? spec.id : styledChannel(kind === 'group' ? CHANNELS.group : CHANNELS.personal, useAppPrefs.getState().notifStyle)
    const sound: string | false = spec.custom ? (spec.sound ?? false) : (kind === 'group' ? 'group.wav' : 'personal.wav')
    const locked = useChatPrefs.getState().locked.includes(key)
    // 11 Dec (owner): ONE notification per chat that updates with a count ("Exi Stars (5 messages)") instead of
    // one per message. The server's closed-app banners for this chat - and our older per-message ones - go away.
    let replacedServer = false
    let mentionHead: string | null = null
    const lines = linesByKey.get(key) ?? []
    for (const m of incoming) {
      const generic = presentedMap.get(m.envelopeId!)
      if (generic && !generic.local) { replacedServer = true; try { await Notifications.dismissNotificationAsync(generic.id) } catch { /* already gone */ } }
      let line = previewOf(m)
      if (kind === 'group') line = `${await senderLabel(m.senderId)}: ${line}`
      lines.push(line)
      // An @mention of me / @All reads "Swetha mentioned you" (row 127).
      const mention = kind === 'group' && !locked ? mentionOf(m.body, myId) : null
      if (mention) mentionHead = rChat23Now(mention === 'me' ? 'rc23.mention.you' : 'rc23.mention.everyone').replace('{name}', await senderLabel(m.senderId))
    }
    // 29 Dec (two-phone test): the notification read "(2 messages) Hi · Hi" while the new message was "Test 1…" -
    // lines from messages already read (on the web, from "Mark as read", or a dismissed banner) stayed in memory, and
    // the newest line fell below what the phone shows. Keep only as many lines as are still unread (at least this batch).
    const unread = unreadIn(key)
    const keep = Math.min(5, Math.max(incoming.length, unread))
    linesByKey.set(key, lines.slice(-keep))
    for (const old of shownByKey.get(key) ?? []) if (old !== chatNotificationId(key)) await Notifications.dismissNotificationAsync(old).catch(() => {})
    const count = Math.max(unread, incoming.length)
    const { title, body } = chatNotification({ content, locked, name, count, lines: linesByKey.get(key) ?? [], head: mentionHead },
      { one: notif1211Now('n12.one'), count: notif1211Now('n12.count'), titleCount: notif1211Now('n12.titleCount') })
    const last = incoming[incoming.length - 1]
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: chatNotificationId(key),
        content: {
          title,
          body,
          // Replacing the server's banner for the same message: it already rang once.
          sound: replacedServer && incoming.length === 1 ? false : sound,
          data: { type: 'message.new', envelopeId: last.envelopeId, chatKey: key, senderId: kind === 'direct' ? id : last.senderId, groupId: kind === 'group' ? id : '', conversationType: kind === 'group' ? 'GROUP' : 'DIRECT' },
          // Reply / Mark as read right from the notification (not for locked chats: that would bypass the lock).
          ...(chatCategoryReady && !locked ? { categoryIdentifier: CHAT_CATEGORY } : {}),
          ...(channelId ? { channelId } : {})
        },
        // 28 Dec: on Android the channel of an immediate notification is read from the TRIGGER; in `content` it was
        // ignored and every banner went to expo's silent "Miscellaneous" fallback channel (vivo: no sound, not shown).
        trigger: immediate(channelId)
      })
      shownByKey.set(key, new Set([chatNotificationId(key)]))
    } catch (e) {
      if (__DEV__) console.warn('[notify] failed', e)
    }
  }
}

/** Lines shown in a chat's notification since it was last cleared (newest last). */
const linesByKey = new Map<string, string[]>()

/** Unread messages in a chat, from the message store (0 if unknown). */
function unreadIn(key: string): number {
  try {
    const { useMessageStore } = require('./messageStore') as typeof import('./messageStore') // eslint-disable-line @typescript-eslint/no-require-imports
    return useMessageStore.getState().conversations().find((c) => c.key === key)?.unread ?? 0
  } catch { return 0 }
}

/** Someone reacted to one of MY messages (from the message store's sync). */
export type ReactionNotice = { key: string; from: string; emoji: string; targetText: string; targetId: string; envelopeId: string | null }

/**
 * "Neetha reacted 👍 to your message: “hello”" (WhatsApp). Reactions travel end-to-end encrypted, so
 * only the phone can word this: after a sync it raises the banner itself, on the chat's channel, and
 * takes down the server's generic "New message" banner for the same envelope if one was shown (app
 * closed). Muted chats, locked chats and the chat on screen stay quiet.
 */
export async function notifyReactions(list: ReactionNotice[], openKey: string | null, myId: string | null): Promise<void> {
  const foreground = AppState.currentState === 'active'
  const content = contentOf(useAppPrefs.getState())
  const preview = content === 'full'
  for (const r of list) {
    if (r.from === myId) continue
    if (r.envelopeId) await dismissPushedFor([r.envelopeId]).catch(() => {})
    if (foreground && r.key === openKey) continue
    if (isMuted(r.key) || useChatPrefs.getState().locked.includes(r.key)) continue
    const [kind, id] = r.key.split(':') as ['direct' | 'group', string]
    const who = await senderLabel(r.from)
    const title = content === 'none' ? 'ExiWave' : kind === 'group' ? await groupLabel(id) : who
    const body = content === 'none' ? notif1211Now('n12.one') : reactionNotice(who, r.emoji, preview ? r.targetText : null, { withText: rListNow('rlist.notif.reacted'), noText: rListNow('rlist.notif.reactedNoText') })
    const identifier = r.envelopeId ? `react:${r.envelopeId}` : `react:${r.targetId}:${r.from}`
    const channelId = styledChannel(kind === 'group' ? CHANNELS.group : CHANNELS.personal, useAppPrefs.getState().notifStyle)
    try {
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title, body,
          sound: kind === 'group' ? 'group.wav' : 'personal.wav',
          // Same shape as a message banner: a tap opens the chat, opening the chat clears it.
          data: { type: 'message.new', reaction: '1', senderId: kind === 'direct' ? id : r.from, groupId: kind === 'group' ? id : '', conversationType: kind === 'group' ? 'GROUP' : 'DIRECT' },
          ...(channelId ? { channelId } : {})
        },
        trigger: immediate(channelId)
      })
      ;(shownByKey.get(r.key) ?? shownByKey.set(r.key, new Set()).get(r.key)!).add(identifier)
    } catch (e) {
      if (__DEV__) console.warn('[notify] reaction failed', e)
    }
  }
}

/**
 * Take down banners the server pushed for envelopes that turned out not to be chat messages (a
 * reaction, edit, delete, timer change…): with the app closed it can only say "New message".
 */
export async function dismissPushedFor(envelopeIds: string[]): Promise<void> {
  if (!envelopeIds.length) return
  const ids = new Set(envelopeIds)
  try {
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      const d = n.request.content.data as { envelopeId?: string } | undefined
      if (d?.envelopeId && ids.has(d.envelopeId)) await Notifications.dismissNotificationAsync(n.request.identifier).catch(() => {})
    }
  } catch { /* nothing shown / not available */ }
}

/**
 * The "Reply" (with a text box) and "Mark as read" buttons on message notifications. Both work without
 * opening the app (handled in features/chat/notificationActions.ts). Registered once per launch with
 * the current app language.
 */
let chatCategoryReady = false
export async function registerChatCategory(): Promise<void> {
  try {
    await Notifications.setNotificationCategoryAsync(CHAT_CATEGORY, [
      { identifier: ACTION_REPLY, buttonTitle: r8Now('r8.nr.reply'), textInput: { submitButtonTitle: r8Now('r8.nr.send'), placeholder: r8Now('r8.nr.placeholder') }, options: { opensAppToForeground: false } },
      { identifier: ACTION_READ, buttonTitle: r8Now('r8.nr.read'), options: { opensAppToForeground: false } }
    ])
    chatCategoryReady = true
  } catch { chatCategoryReady = false }
}
void registerChatCategory()

/** Opening a chat clears its notifications from the shade/lock screen (local and remote alike). */
export async function clearNotificationsFor(key: string): Promise<void> {
  const ids = shownByKey.get(key)
  linesByKey.delete(key)
  await Notifications.dismissNotificationAsync(chatNotificationId(key)).catch(() => {})
  if (ids) { for (const id of ids) await Notifications.dismissNotificationAsync(id).catch(() => {}); shownByKey.delete(key) }
  try {
    const [kind, id] = key.split(':') as ['direct' | 'group', string]
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      const d = n.request.content.data as { type?: string; senderId?: string; groupId?: string } | undefined
      if (d?.type !== 'message.new') continue
      const match = kind === 'group' ? d.groupId === id : !d.groupId && d.senderId === id
      if (match) await Notifications.dismissNotificationAsync(n.request.identifier).catch(() => {})
    }
  } catch { /* ignore */ }
}

/** Launcher icon badge = total unread across chats (Android launchers that support badges, and iOS). */
export function setUnreadBadge(count: number): void {
  // Settings → Notifications → App icon badge off: keep the launcher count at 0.
  void Notifications.setBadgeCountAsync(badgeCount(count, useAppPrefs.getState().notifStyle)).catch(() => {})
}

/**
 * TC-287 / 11 Dec: "Show in notifications" changed. Chat notifications already in the shade follow the new choice
 * at once: "Name only" drops the message text, "Nothing" drops the name too (nothing stays readable on the lock
 * screen). Choosing more detail leaves them; new messages show it.
 */
export async function applyPreviewSetting(content: NotifContent): Promise<void> {
  if (content === 'full') return
  try {
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      const c = n.request.content
      const d = c.data as { type?: string; chatKey?: string } | undefined
      if (d?.type !== 'message.new' || !n.request.identifier.startsWith('chat:')) continue
      const count = Math.max(1, d.chatKey ? unreadIn(d.chatKey) : 1)
      const body = count > 1 ? notif1211Now('n12.count').replace('{n}', String(count)) : notif1211Now('n12.one')
      const title = content === 'none' ? 'ExiWave' : (c.title ?? 'ExiWave').replace(/ \(\d+ [^)]*\)$/, '')
      if (d.chatKey) linesByKey.delete(d.chatKey)
      await Notifications.scheduleNotificationAsync({
        identifier: n.request.identifier,
        content: { title, body, data: c.data, sound: false, ...(c.categoryIdentifier ? { categoryIdentifier: c.categoryIdentifier } : {}) },
        trigger: immediate(n.request.trigger && 'channelId' in n.request.trigger ? (n.request.trigger as { channelId?: string }).channelId
          : styledChannel((c.data as { conversationType?: string } | undefined)?.conversationType === 'GROUP' ? CHANNELS.group : CHANNELS.personal, useAppPrefs.getState().notifStyle))
      })
    }
  } catch { /* nothing to update */ }
}

/**
 * 5 Dec (owner): "I've read everything, but the app icon still shows a number". Many Android launchers count the
 * notifications still in the tray, so a message notification that outlived its chat being read (a late push, a
 * reaction, a read on ExiWave Web) kept a number on the icon. When the app comes to the front: notifications for
 * chats with nothing unread are removed, and the icon count is set again.
 */
export async function reconcileTray(unreadByKey: Record<string, number>, total: number): Promise<number> {
  let removed = 0
  try {
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      const key = trayKeyOf(n.request.content.data as Record<string, unknown> | undefined)
      if (key && !(unreadByKey[key] > 0)) { await Notifications.dismissNotificationAsync(n.request.identifier).catch(() => {}); removed++ }
    }
  } catch { /* nothing shown / not available */ }
  setUnreadBadge(total)
  return removed
}
