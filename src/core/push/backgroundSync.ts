import * as Notifications from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { bannerAlreadyShown, pushFieldOf, pushTypeOf, STATUS_LIKE_NAME } from '../realtime/catchUpModel'

/**
 * A message push reached this phone while ExiWave is in the background: pull the message in right
 * away. Syncing acknowledges it to the server (PERSISTED), which is what turns the sender's single
 * grey tick into double grey ticks ("delivered") — before, nothing ran until the user opened the app,
 * so the sender kept one tick although the notification had arrived.
 *
 * Runs through expo-notifications' background task. A fully closed Android app only runs it for
 * data-only pushes, so the server sends a silent `message.sync` wake-up next to every visible
 * chat push (iOS: content-available). Separate from the notification-action task, which ignores
 * received notifications.
 */
export const PUSH_SYNC_TASK = 'exiwave-push-sync'

/**
 * This file is the FIRST thing index.ts loads (the task must exist before the router starts), so it
 * must not pull the app in at load time: that changed the order the app's files load in and crashed
 * start-up through an import cycle (16 Nov). Everything else is required lazily, when a push arrives.
 */
async function ensureSignedIn(): Promise<boolean> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useAuthStore } = require('../auth/authStore') as typeof import('../auth/authStore')
  if (useAuthStore.getState().status === 'signedIn') return true
  if (useAuthStore.getState().status === 'switching') return false // the app is opening the other account
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { bootstrapSession } = require('../auth/session') as typeof import('../auth/session')
  await bootstrapSession().catch(() => {})
  return useAuthStore.getState().status === 'signedIn'
}

async function syncFromPush(envelopeId: string | null): Promise<void> {
  // The visible push for this message is (or will be) on screen already: the sync must not add a second one.
  if (envelopeId) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { markShownByPush } = require('../../features/chat/notifier') as typeof import('../../features/chat/notifier')
    markShownByPush(envelopeId)
  }
  if (!(await ensureSignedIn())) return
  // Lazy: the message store imports the notifier, which imports push.ts (import cycle at load time).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useMessageStore } = require('../../features/chat/messageStore') as typeof import('../../features/chat/messageStore')
  await useMessageStore.getState().hydrate()
  await useMessageStore.getState().sync()
  // 30 Dec: if my ExiWave Web asked for files, finish uploading them before the app goes back to sleep.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { mediaHandoffIdle } = require('../../features/chat/mediaHandoff') as typeof import('../../features/chat/mediaHandoff')
  await mediaHandoffIdle()
}

/**
 * App closed: the server's "Someone liked your status." is on screen; swap it for "Neetha liked your
 * status" using the name saved on this phone (tester row 33). The visible push and this silent one can
 * arrive in either order, so the generic banner is checked for once more a few seconds later.
 */
async function nameStatusLike(likerId: string, statusId: string | null): Promise<void> {
  await ensureSignedIn()
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { notifyStatusLike, dismissGenericLike } = require('../../features/status/likeNotice') as typeof import('../../features/status/likeNotice')
  await notifyStatusLike(likerId, statusId)
  await new Promise((r) => setTimeout(r, 4000))
  await dismissGenericLike(likerId, statusId)
}

try {
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(PUSH_SYNC_TASK, async ({ data }) => {
    if (!data || typeof data !== 'object' || 'actionIdentifier' in data) return Notifications.BackgroundNotificationTaskResult.NoData
    const type = pushTypeOf(data)
    if (type === STATUS_LIKE_NAME) {
      const likerId = pushFieldOf(data, 'likerId')
      if (!likerId) return Notifications.BackgroundNotificationTaskResult.NoData
      try {
        await nameStatusLike(likerId, pushFieldOf(data, 'statusId'))
        return Notifications.BackgroundNotificationTaskResult.NewData
      } catch {
        return Notifications.BackgroundNotificationTaskResult.Failed
      }
    }
    // 29 Dec (tester row 72: "the phone kept ringing after the caller hung up"): with ExiWave in the background its
    // JavaScript may be asleep, so the socket's "call.ended" and the 3-second check never run. The caller's
    // "call.cancelled" push wakes this task: stop the ringing screen and ringtone right here.
    if (type === 'call.cancelled') {
      const callId = pushFieldOf(data, 'callId')
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { useCallStore } = require('../calls/callStore') as typeof import('../calls/callStore')
        const st = useCallStore.getState()
        if (callId && st.phase === 'incoming' && (st.call?.id === callId || st.group?.callId === callId)) {
          st.onFrame({ type: 'call.ended', data: { callId, reason: 'CANCELLED' } } as never)
        }
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { dismissCallNotifications } = require('./push') as typeof import('./push')
        await dismissCallNotifications(callId ?? undefined)
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { queryClient } = require('../query') as typeof import('../query')
        void queryClient.invalidateQueries({ queryKey: ['calls'] })
      } catch { /* nothing ringing here */ }
      return Notifications.BackgroundNotificationTaskResult.NewData
    }
    // 29 Dec (two-phone test): any call push (missed, cancelled, ended) makes the call history stale, so the chat's
    // "Missed video call" card and the list preview appear without reopening Calls.
    if (type && type.startsWith('call.')) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { queryClient } = require('../query') as typeof import('../query')
        void queryClient.invalidateQueries({ queryKey: ['calls'] })
      } catch { /* app not running */ }
    }
    if (!type || !type.startsWith('message.')) return Notifications.BackgroundNotificationTaskResult.NoData
    try {
      await syncFromPush(bannerAlreadyShown(type, pushFieldOf(data, 'shown')) ? pushFieldOf(data, 'envelopeId') : null)
      return Notifications.BackgroundNotificationTaskResult.NewData
    } catch {
      return Notifications.BackgroundNotificationTaskResult.Failed
    }
  })
} catch { /* not available (web / tests) */ }

/** Register once (idempotent); called with push registration. */
export async function registerPushSyncTask(): Promise<void> {
  try {
    if (!(await TaskManager.isTaskRegisteredAsync(PUSH_SYNC_TASK))) await Notifications.registerTaskAsync(PUSH_SYNC_TASK)
  } catch { /* background tasks unavailable: foreground catch-up still syncs */ }
}
