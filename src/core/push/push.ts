import { ExiCalls } from '../../../modules/exi-calls'
import * as Notifications from 'expo-notifications'
import * as Device from 'expo-device'
import { Platform, Linking } from 'react-native'
import { router } from 'expo-router'
import { APP_CONFIG } from '../config'
import { consoleLink } from './links'
import { apiPut, apiDelete, apiPatch } from '../http/client'
import { contentOf, serverLevel } from '../../features/chat/notifGroupModel'
import { registerBeforeSignOut } from '../auth/session'
import { tNow } from '../i18n'
import { exiNow } from '../i18n/extra/exi'
import { registerPushSyncTask } from './backgroundSync'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { AppState } from 'react-native'
import { PUSH_REG_KEY, needsPushRegistration, parseReg, retryDelay } from './pushRegModel'
import { isSilentWakeUp } from '../realtime/catchUpModel'
import { useAppPrefs } from '../prefs/appPrefs'
import { ensureSpaceChannels } from '../../features/spaces/spaceSound'
import { styleSuffix, styledChannel, isStyledVariant, channelSettingsFor, foregroundBehaviour, isDefaultStyle, STYLED_BASES, type NotifStyle } from '../../features/notifications/notifStyle'

/**
 * Push notifications. The backend (com.exiwave.notifications) sends through Expo's push service to
 * the token registered here (PUT /api/v1/devices/me/push-token). `data.type` drives what a tap opens:
 *   message.new   → the conversation           call.incoming  → the incoming-call screen
 *   call.missed   → Calls tab                   call.cancelled → silent: dismiss the ringing screen
 *   group.invite  → Circles/Groups              status.new     → Share & Explore
 *   reminder.due  → the reminder                security.event → Settings/Devices
 *   message.reminder → the chat, at the message (local "Remind me" and event reminders)
 *   reminder.alarm → the alarm (ALARM reminders also ring from an exact LOCAL notification on the
 *                    `alarms` channel — see features/exi/alarms.ts; the push is the backstop)
 *
 * Three message channels, each with its own sound (WhatsApp-style): personal chats, groups and
 * communities (circles). Android fixes a channel's sound/importance at creation time, hence the
 * "-v2" ids — the backend sends to the same ids (ExpoPushProvider). All channels are visible on the
 * lock screen. Messages that arrive over the realtime socket (app open or recently backgrounded —
 * the backend skips the push then) are raised locally by features/chat/notifier.ts on the same
 * channels, so the user hears the same sound either way.
 */
let currentToken: string | null = null

export const CHANNELS = {
  personal: 'messages-v2',
  group: 'groups-v2',
  community: 'communities-v2',
  /** Incoming calls when the app isn't running: rings with ExiWave's ringtone (calls-v2 had no ringtone). */
  calls: 'calls-v3',
  /** Exi alarms: MAX importance, ringtone, bypasses Do Not Disturb. */
  alarms: 'alarms-v1',
  default: 'default'
} as const

Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const data = (n.request.content.data ?? {}) as PushData & { media?: string }
    const type = data.type
    if (type === 'call.incoming' && data.callId) {
      // Ring through the call store when the app is running (full-screen incoming UI + InCallManager
      // ringtone). If the store is already ringing (socket frame arrived first) or busy, stay silent.
      // When the app is NOT running this handler never runs: Android shows the push itself on the
      // "calls" channel, which carries the ringtone sound and MAX importance.
      const store = callStore()
      const wasIdle = store.getState().phase === 'idle'
      if (wasIdle) store.getState().presentIncoming(data.callId, data.callerId ?? '', (data.media as 'AUDIO' | 'VIDEO') ?? 'AUDIO')
      return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }
    }
    // Silent "fetch now" companion of a chat push (also arrives while the app is open): never a banner.
    if (isSilentWakeUp(type)) return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }
    if (type === 'call.cancelled') {
      const store = callStore()
      const st = store.getState()
      if (st.phase === 'incoming' && st.call?.id === data.callId) st.reset()
      void dismissCallNotifications(data.callId)
      return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }
    }
    // A chat muted for 8 hours / 1 week / always: no banner or sound (the badge still counts it).
    // Reminders ring on the phone itself (alarm-style); the server's copy would be a second alert.
    if (type === 'reminder.due') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { ringingRemindersAvailable } = require('../../features/reminders/nativeAlarm') as typeof import('../../features/reminders/nativeAlarm')
      if (ringingRemindersAvailable()) return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }
    }
    // The server's generic "Someone liked your status.": show the named one instead (tester row 33).
    if (type === 'status.like' && (data as { local?: string }).local !== '1') {
      const likerId = (data as { likerId?: string }).likerId
      if (likerId) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { notifyStatusLike } = require('../../features/status/likeNotice') as typeof import('../../features/status/likeNotice')
        void notifyStatusLike(likerId, (data as { statusId?: string }).statusId ?? null)
        return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }
      }
    }
    if (type === 'message.new') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { useChatPrefs } = require('../../features/chat/chatPrefs') as typeof import('../../features/chat/chatPrefs')
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { shouldSilencePush } = require('../../features/groups/groupModel') as typeof import('../../features/groups/groupModel')
      if (shouldSilencePush(data, useChatPrefs.getState().mutedUntil, Date.now())) return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: true }
    }
    // Settings → Notifications: "Pop-up notifications" off = no banner over the app (still in the list, with sound);
    // "App icon badge" off = the launcher count isn't touched.
    const fg = foregroundBehaviour(useAppPrefs.getState().notifStyle)
    return { shouldShowBanner: fg.shouldShowBanner, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: fg.shouldSetBadge }
  }
})

function callStore() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('../calls/callStore') as typeof import('../calls/callStore')).useCallStore
}

/** Remove the OS-shown "incoming call" notification once the call is answered, declined or cancelled. */
export async function dismissCallNotifications(callId?: string) {
  // TC-322: the native ringing service / call notification for this call too (synchronously, before any await, so
  // a caller that starts its own ringtone right after this is not cut off by a late stop).
  if (Platform.OS === 'android') { try { ExiCalls.cancelIncomingCall(callId ?? '') } catch { /* older build */ } }
  try {
    const shown = await Notifications.getPresentedNotificationsAsync()
    for (const n of shown) {
      const d = n.request.content.data as PushData | undefined
      if (d?.type === 'call.incoming' && (!callId || d.callId === callId)) await Notifications.dismissNotificationAsync(n.request.identifier)
    }
  } catch { /* ignore */ }
}

export async function createAndroidChannels() {
  if (Platform.OS !== 'android') return
  const common = {
    importance: Notifications.AndroidImportance.HIGH,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    enableLights: true,
    lightColor: '#3B82F6',
    enableVibrate: true,
    showBadge: true
  }
  await Notifications.setNotificationChannelGroupAsync('chats', { name: tNow('push.group.chats') })
  await Notifications.setNotificationChannelAsync(CHANNELS.personal, { ...common, name: tNow('push.ch.personal'), groupId: 'chats', sound: 'personal.wav', vibrationPattern: [0, 250, 150, 250] })
  await Notifications.setNotificationChannelAsync(CHANNELS.group, { ...common, name: tNow('push.ch.group'), groupId: 'chats', sound: 'group.wav', vibrationPattern: [0, 200, 100, 200, 100, 200] })
  await Notifications.setNotificationChannelAsync(CHANNELS.community, { ...common, name: tNow('push.ch.community'), groupId: 'chats', sound: 'community.wav', vibrationPattern: [0, 400, 200, 400] })
  await Notifications.setNotificationChannelAsync(CHANNELS.default, { ...common, name: tNow('push.ch.general'), importance: Notifications.AndroidImportance.DEFAULT })
  await Notifications.setNotificationChannelAsync(CHANNELS.calls, {
    ...common,
    name: tNow('push.ch.calls'),
    importance: Notifications.AndroidImportance.MAX,
    sound: 'ringtone.wav',
    audioAttributes: { usage: Notifications.AndroidAudioUsage.NOTIFICATION_RINGTONE, contentType: Notifications.AndroidAudioContentType.SONIFICATION },
    vibrationPattern: [0, 800, 600, 800, 600, 800]
  })
  // Kept for pushes from a server that still names the old channel (same behaviour as before).
  await Notifications.setNotificationChannelAsync('calls-v2', {
    ...common,
    name: tNow('push.ch.calls'),
    importance: Notifications.AndroidImportance.MAX,
    sound: 'ringtone.wav',
    vibrationPattern: [0, 800, 600, 800, 600, 800]
  })
  await Notifications.setNotificationChannelAsync(CHANNELS.alarms, {
    ...common,
    name: exiNow('push.ch.alarms'),
    importance: Notifications.AndroidImportance.MAX,
    sound: 'ringtone.wav',
    bypassDnd: true,
    vibrationPattern: [0, 800, 600, 800, 600, 800]
  })
  // Old single-channel setup from earlier builds: remove so users don't see a dead "Messages" entry.
  await Notifications.deleteNotificationChannelAsync('messages').catch(() => {})
  await applyNotifStyle(useAppPrefs.getState().notifStyle).catch(() => {})
}

/** Base channel → its name, sound and vibration (the same as above; styled copies differ only in the user's choices). */
function baseChannel(base: typeof STYLED_BASES[number]): { name: string; sound?: string; vibrationPattern?: number[]; importance: 'HIGH' | 'DEFAULT'; groupId?: string } {
  switch (base) {
    case 'messages-v2': return { name: tNow('push.ch.personal'), sound: 'personal.wav', vibrationPattern: [0, 250, 150, 250], importance: 'HIGH', groupId: 'chats' }
    case 'groups-v2': return { name: tNow('push.ch.group'), sound: 'group.wav', vibrationPattern: [0, 200, 100, 200, 100, 200], importance: 'HIGH', groupId: 'chats' }
    case 'communities-v2': return { name: tNow('push.ch.community'), sound: 'community.wav', vibrationPattern: [0, 400, 200, 400], importance: 'HIGH', groupId: 'chats' }
    default: return { name: tNow('push.ch.general'), importance: 'DEFAULT' }
  }
}

/**
 * Settings → Notifications (vibration / pop-up / lock screen / badge). Android can't change an existing channel,
 * so a non-default choice gets its own copies of the chat channels; old copies are removed. The native push
 * handler is told which copy to use (pushes arrive naming the original channel). Never throws.
 */
export async function applyNotifStyle(style: NotifStyle): Promise<void> {
  if (Platform.OS !== 'android') return
  const suffix = styleSuffix(style)
  try {
    if (!isDefaultStyle(style)) {
      for (const base of STYLED_BASES) {
        const b = baseChannel(base)
        const c = channelSettingsFor(style, b.importance)
        await Notifications.setNotificationChannelAsync(styledChannel(base, style), {
          name: b.name,
          ...(b.groupId ? { groupId: b.groupId } : {}),
          ...(b.sound ? { sound: b.sound } : {}),
          importance: c.importance === 'HIGH' ? Notifications.AndroidImportance.HIGH : Notifications.AndroidImportance.DEFAULT,
          lockscreenVisibility: c.lockscreen === 'PUBLIC' ? Notifications.AndroidNotificationVisibility.PUBLIC : Notifications.AndroidNotificationVisibility.SECRET,
          enableVibrate: c.enableVibrate,
          ...(c.enableVibrate && b.vibrationPattern ? { vibrationPattern: b.vibrationPattern } : {}),
          enableLights: true,
          lightColor: '#3B82F6',
          showBadge: c.showBadge
        })
      }
    }
    // Copies made for an earlier choice are removed so the phone's settings list stays tidy.
    const keep = new Set(STYLED_BASES.map((b) => styledChannel(b, style)))
    for (const ch of await Notifications.getNotificationChannelsAsync()) {
      if (ch?.id && isStyledVariant(ch.id) && !keep.has(ch.id)) await Notifications.deleteNotificationChannelAsync(ch.id).catch(() => {})
    }
  } catch { /* channels unavailable: pushes keep using the original channels */ }
  try { ExiCalls.setNotifStyle(suffix) } catch { /* older native build */ }
}

/** Asks for permission (once), gets the Expo push token and registers it with the backend. */
export async function registerForPush(): Promise<string | null> {
  if (!Device.isDevice) return null
  // A message push received in the background pulls the message in (and acks it → sender's ticks).
  void registerPushSyncTask()
  await createAndroidChannels()
  // 23 Dec: channels for a Groups / Circles / Channels tone or vibration picked in their settings.
  void ensureSpaceChannels().catch(() => { /* the normal channels still work */ })
  const existing = await Notifications.getPermissionsAsync()
  let granted = existing.granted
  if (!granted && existing.canAskAgain) granted = (await Notifications.requestPermissionsAsync()).granted
  if (!granted) return null
  if (!APP_CONFIG.easProjectId) {
    if (__DEV__) console.warn('[push] EAS_PROJECT_ID not set; push disabled')
    return null
  }
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: APP_CONFIG.easProjectId })
  currentToken = token
  await apiPut('/devices/me/push-token', { pushToken: token, provider: 'expo' })
  await notePushRegistered(token)
  // 11 Dec: the server's closed-app push follows the person's "Show in notifications" choice (chat name or not).
  void apiPatch('/notifications/preferences', { previewLevel: serverLevel(contentOf(useAppPrefs.getState())) }).catch(() => {})
  return token
}

/** Remember which sign-in (device) the server has this token for (see pushRegModel). */
async function notePushRegistered(token: string): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useAuthStore } = require('../auth/authStore') as typeof import('../auth/authStore')
    const deviceId = useAuthStore.getState().deviceId ?? ''
    await AsyncStorage.setItem(PUSH_REG_KEY, JSON.stringify({ deviceId, token, at: Date.now() }))
  } catch { /* storage unavailable: registers again next time */ }
}

/**
 * 18 Dec: keep this sign-in registered for pushes. Registers now if the server hasn't confirmed this device + token
 * (or it's been a while), retries failures with growing waits, again whenever ExiWave comes to the foreground, and
 * when Android hands the phone a new push token. Returns the stop function.
 */
export function keepPushRegistered(): () => void {
  let alive = true
  let timer: ReturnType<typeof setTimeout> | null = null
  let running = false
  const attempt = async (n: number, force: boolean) => {
    if (!alive || running) return
    running = true
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { useAuthStore } = require('../auth/authStore') as typeof import('../auth/authStore')
      const st = useAuthStore.getState()
      if (st.status !== 'signedIn') return
      const saved = parseReg(await AsyncStorage.getItem(PUSH_REG_KEY).catch(() => null))
      if (!force && !needsPushRegistration(saved, st.deviceId, currentToken, Date.now())) return
      // null = no permission / not a real phone: asking again would only repeat the permission prompt.
      await registerForPush()
    } catch (e) {
      if (__DEV__) console.warn('[push] registration failed', e)
      const wait = retryDelay(n)
      if (alive && wait != null) { if (timer) clearTimeout(timer); timer = setTimeout(() => { void attempt(n + 1, true) }, wait) }
    } finally { running = false }
  }
  void attempt(0, true)
  const app = AppState.addEventListener('change', (st) => { if (st === 'active') void attempt(0, false) })
  let tokenSub: { remove: () => void } | null = null
  try { tokenSub = Notifications.addPushTokenListener(() => { currentToken = null; void attempt(0, true) }) } catch { /* not available */ }
  return () => { alive = false; if (timer) clearTimeout(timer); app.remove(); tokenSub?.remove() }
}

/** Diagnostic for Settings → Notifications: did this device get a push token, and if not, why. */
export async function pushStatus(): Promise<{ permission: string; token: string | null; error: string | null }> {
  try {
    const p = await Notifications.getPermissionsAsync()
    if (!p.granted) return { permission: p.status, token: null, error: tNow('push.noPermission') }
    if (!Device.isDevice) return { permission: p.status, token: null, error: tNow('push.needsDevice') }
    if (currentToken) return { permission: p.status, token: currentToken, error: null }
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId: APP_CONFIG.easProjectId })
    currentToken = data
    return { permission: p.status, token: data, error: null }
  } catch (e) {
    // On Android the usual cause is a build without google-services.json (Firebase not initialised).
    return { permission: 'unknown', token: null, error: e instanceof Error ? e.message : String(e) }
  }
}

registerBeforeSignOut(async () => {
  if (!currentToken) return
  try {
    await apiDelete('/devices/me/push-token')
  } catch { /* best effort */ }
  currentToken = null
  await AsyncStorage.removeItem(PUSH_REG_KEY).catch(() => {})
  await Notifications.setBadgeCountAsync(0).catch(() => {})
})

export type PushData = {
  type?: string
  envelopeId?: string
  senderId?: string
  conversationType?: string
  groupId?: string
  callId?: string
  callerId?: string
  reminderId?: string
  roomId?: string
}

/** Where a tapped push goes. */
function pointHomeAt(kind: 'direct' | 'group', id: string) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useSegmentRequest, segmentForChat } = require('../../features/home/homeTab') as typeof import('../../features/home/homeTab')
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useSpacePrefs } = require('../../features/spaces/spacePrefs') as typeof import('../../features/spaces/spacePrefs')
    useSegmentRequest.getState().request(segmentForChat(kind, id, useSpacePrefs.getState().circleChatIds))
  } catch { /* the chat still opens */ }
}

export function openFromPush(data: PushData | undefined) {
  if (!data?.type) return
  switch (data.type) {
    case 'message.new':
      // 28 Dec (tester row 2): Back from a group opened here returns to Groups (Circles for a circle's chat).
      if (data.groupId) { pointHomeAt('group', data.groupId); router.push({ pathname: '/chat/[id]', params: { id: data.groupId, kind: 'group' } }) }
      else if (data.senderId) router.push({ pathname: '/chat/[id]', params: { id: data.senderId, kind: 'direct' } })
      return
    case 'message.reminder': {
      // A message reminder or an event reminder: open the chat at that message.
      const { key, messageId } = data as { key?: string; messageId?: string }
      const i = key ? key.indexOf(':') : -1
      if (!key || i <= 0) return
      const kind = key.slice(0, i) === 'group' ? 'group' : 'direct'
      if (kind === 'group') pointHomeAt('group', key.slice(i + 1))
      router.push({ pathname: '/chat/[id]', params: { id: key.slice(i + 1), kind, ...(messageId ? { msg: messageId } : {}) } })
      return
    }
    case 'call.incoming':
      // Cold start from the OS notification: ring + show the incoming screen (the overlay lives in the root layout).
      // 18 Dec (owner): clear the notification FIRST — that also stops the phone's ringer, which the app's own
      // ringtone uses. It used to run after, so opening ExiWave from the call notification silenced the call.
      void dismissCallNotifications(data.callId)
      if (data.callId) {
        const st = callStore().getState()
        if (st.phase === 'incoming' && st.call?.id === data.callId) (require('../calls/callAudio') as typeof import('../calls/callAudio')).callAudio.ensureRinging()
        else st.presentIncoming(data.callId, data.callerId ?? '', ((data as { media?: string }).media as 'AUDIO' | 'VIDEO') ?? 'AUDIO')
      }
      return
    case 'call.group':
      if (data.callId && data.groupId) {
        // Show the incoming screen (join / dismiss); the store checks the call is still active when joining.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { useCallStore } = require('../calls/callStore') as typeof import('../calls/callStore')
        useCallStore.getState().presentGroupIncoming(data.callId, data.groupId, (data as { starterId?: string }).starterId ?? '', ((data as { media?: string }).media as 'AUDIO' | 'VIDEO') ?? 'AUDIO')
      }
      return
    case 'call.missed':
      router.push('/(tabs)/calls')
      return
    case 'business.handoff': {
      // "Customer waiting": open that chat in the ExiWave Connect console (where the team replies).
      const url = consoleLink((data as { url?: string }).url)
      if (url) void Linking.openURL(url)
      return
    }
    case 'group.voicechat.started':
      // Non-ringing "Voice chat started in …": open the group, where one tap joins.
      if (data.groupId) router.push({ pathname: '/group/[id]', params: { id: data.groupId } } as never)
      return
    case 'group.invite':
      router.push('/(tabs)/circles')
      return
    case 'circle.invite':
    case 'circle.event':
      router.push('/(tabs)/circles')
      return
    case 'circle.announcement': {
      // TC-247: a new community announcement opens that community's Announcements tab.
      const circleId = (data as { circleId?: string }).circleId
      if (circleId) router.push({ pathname: '/circle/[id]', params: { id: circleId, tab: 'announcements' } })
      else router.push('/(tabs)/circles')
      return
    }
    case 'circle.verification': {
      const circleId = (data as { circleId?: string }).circleId
      if (circleId) router.push({ pathname: '/circle/verify/[id]', params: { id: circleId } })
      else router.push('/(tabs)/circles')
      return
    }
    case 'verification.queue': {
      // Reviews happen on the web console.
      const requestId = (data as { requestId?: string }).requestId
      void Linking.openURL(requestId ? `${APP_CONFIG.reviewUrl}/requests/${requestId}` : APP_CONFIG.reviewUrl).catch(() => {})
      return
    }
    case 'game.room.invite':
    case 'game.room.turn':
    case 'game.room.finished': {
      const roomId = data.roomId
      if (roomId) router.push(`/game/room/${roomId}` as never)
      else router.push('/(tabs)/games' as never)
      return
    }
    case 'game.challenge':
    case 'game.accepted':
    case 'game.finished':
      if ((data as { challengeId?: string }).challengeId) router.push(`/game/challenge/${(data as { challengeId?: string }).challengeId}` as never)
      else router.push('/(tabs)/games' as never)
      return
    case 'status.new':
    case 'status.live': // "Your scheduled status is now live"
      router.push('/status')
      return
    case 'status.like': {
      // "X liked your status" → open that status with its viewers list.
      const statusId = (data as { statusId?: string }).statusId
      router.push({ pathname: '/status/view', params: { author: 'me', ...(statusId ? { statusId } : {}), viewers: '1' } } as never)
      return
    }
    case 'call.link': {
      const token = (data as { token?: string }).token
      router.push(token ? ({ pathname: '/call/[token]', params: { token } } as never) : ('/call-links' as never))
      return
    }
    case 'channel.status': {
      // 23 Dec: a followed channel posted a Status → watch it.
      const channelId = (data as { channelId?: string }).channelId
      router.push(channelId ? ({ pathname: '/channel-status', params: { id: channelId } } as never) : ('/channels' as never))
      return
    }
    case 'channel.admin-invite': {
      // 30 Dec (owner): "Channel admin invite" → the invite (Accept invite / View channel).
      const inviteId = (data as { inviteId?: string }).inviteId
      router.push(inviteId ? ({ pathname: '/channel-admin-invite', params: { id: inviteId } } as never) : ('/channels' as never))
      return
    }
    case 'channel.admin-accepted':
    case 'channel.ownership':
    case 'channel.post': {
      const channelId = (data as { channelId?: string }).channelId
      router.push(channelId ? ({ pathname: '/channel/[id]', params: { id: channelId } } as never) : ('/channels' as never))
      return
    }
    case 'reminder.due':
    case 'reminder.alarm':
      router.push(data.reminderId ? { pathname: '/lists', params: { tab: 'reminders', reminder: data.reminderId } } : '/lists')
      return
    case 'security.event':
      router.push('/settings/devices')
      return
    default:
      return
  }
}
