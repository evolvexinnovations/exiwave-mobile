import * as Notifications from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { useAuthStore } from '../../core/auth/authStore'
import { bootstrapSession } from '../../core/auth/session'
import { useMessageStore } from './messageStore'
import { clearNotificationsFor, setUnreadBadge } from './notifier'
import { parseChatAction, routeOfKey, CHAT_CATEGORY } from './round8Model'

/**
 * "Reply" and "Mark as read" on message notifications. A reply goes through the normal (end-to-end
 * encrypted) send path; both mark the chat read. On Android a button tap while the app is in the
 * background or closed runs the task below (headless); while it's open the response listener in
 * AppServices calls `handleChatNotificationResponse`. Each response is handled once.
 */
export const CHAT_ACTION_TASK = 'exiwave-chat-notification-action'
const handled = new Set<string>()

type ResponseLike = { actionIdentifier: string; userText?: string; notification: { date: number; request: { identifier: string; content: { data?: unknown; categoryIdentifier?: string | null } } } }

/** True when this response was a chat button (Reply / Mark as read) and has been taken care of. */
export function handleChatNotificationResponse(r: ResponseLike): boolean {
  const action = parseChatAction(r.actionIdentifier, r.userText, r.notification.request.content.data as { type?: string; senderId?: string; groupId?: string } | undefined)
  if (!action) return false
  const once = `${r.notification.request.identifier}:${r.actionIdentifier}:${r.notification.date}`
  if (handled.has(once)) return true
  handled.add(once)
  void run(action, r.notification.request.identifier)
  return true
}

async function run(action: NonNullable<ReturnType<typeof parseChatAction>>, notificationId: string): Promise<void> {
  try {
    if (useAuthStore.getState().status === 'switching') return
    if (useAuthStore.getState().status !== 'signedIn') await bootstrapSession()
    if (useAuthStore.getState().status !== 'signedIn') return
    const store = useMessageStore.getState()
    await store.hydrate()
    const route = routeOfKey(action.key)
    if (!route) return
    if (action.kind === 'reply') {
      if (route.kind === 'group') await store.sendGroup(route.id, action.text)
      else await store.sendDirect(route.id, action.text)
    }
    useMessageStore.getState().markRead(action.key, true)
    await Notifications.dismissNotificationAsync(notificationId).catch(() => {})
    await clearNotificationsFor(action.key)
    setUnreadBadge(useMessageStore.getState().unreadTotal())
  } catch {
    // The reply shows as failed (tap to retry) in the chat; nothing else to do from a notification.
  }
}

// Android: button taps while the app is backgrounded/closed arrive here (expo-notifications).
try {
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(CHAT_ACTION_TASK, async ({ data }) => {
    if (data && typeof data === 'object' && 'actionIdentifier' in data) {
      const r = data as unknown as ResponseLike
      const cat = r.notification?.request?.content?.categoryIdentifier
      if (!cat || cat === CHAT_CATEGORY) handleChatNotificationResponse(r)
    }
    return Notifications.BackgroundNotificationTaskResult.NoData
  })
} catch { /* not available (web / tests) */ }

/** Register the background task once (idempotent). */
export async function registerChatActionTask(): Promise<void> {
  try {
    if (!(await TaskManager.isTaskRegisteredAsync(CHAT_ACTION_TASK))) await Notifications.registerTaskAsync(CHAT_ACTION_TASK)
  } catch { /* background tasks unavailable: the in-app listener still handles taps while the app runs */ }
}
