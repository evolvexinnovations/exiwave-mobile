import * as Notifications from 'expo-notifications'
import { CHANNELS } from '../../core/push/push'
import { useAuthStore } from '../../core/auth/authStore'
import { r8Now } from '../../core/i18n/extra/round8chat'
import { useMessageStore } from './messageStore'
import { useRound8Store } from './round8Store'
import { eventReminderTimes, isEventBody, myRsvp } from './events'

/**
 * Local reminders for events you're going to (or maybe): 1 h before and at the start (contract §4).
 * Re-planned whenever your answer, the time, or the cancel state changes. Tapping one opens the chat
 * at the event (`message.reminder` → openFromPush).
 */
export async function refreshEventReminders(key: string, messageId: string): Promise<void> {
  const store = useRound8Store.getState()
  for (const id of store.eventNotifs[messageId] ?? []) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
  store.setEventNotifs(messageId, [])
  const msg = (useMessageStore.getState().byConversation[key] ?? []).find((m) => m.id === messageId)
  if (!msg || msg.deleted || !isEventBody(msg.body)) return
  const ev = msg.body.event
  const me = useAuthStore.getState().userId
  const times = eventReminderTimes(ev, myRsvp(ev, me, msg.senderId), Date.now())
  const ids: string[] = []
  for (const r of times) {
    const identifier = `event:${messageId}:${r.kind}`
    try {
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title: r8Now(r.kind === 'before' ? 'r8.ev.remindBefore' : 'r8.ev.remindStart', { title: ev.title }),
          body: ev.location ?? '',
          sound: 'group.wav',
          data: { type: 'message.reminder', key, messageId }
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: CHANNELS.group }
      })
      ids.push(identifier)
    } catch { /* notifications off: the event card still shows the time */ }
  }
  useRound8Store.getState().setEventNotifs(messageId, ids)
}
