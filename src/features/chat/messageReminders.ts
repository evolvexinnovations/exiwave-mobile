import * as Notifications from 'expo-notifications'
import { CHANNELS } from '../../core/push/push'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { styledChannel } from '../notifications/notifStyle'
import { r8Now } from '../../core/i18n/extra/round8chat'
import { useRound8Store } from './round8Store'
import { ringingRemindersAvailable, scheduleRingingReminder, cancelRingingReminder } from '../reminders/nativeAlarm'
import { messageReminderLink } from '../reminders/ringingModel'
import { rExiNow } from '../../core/i18n/extra/r1116Exi'

/**
 * "Remind me" on a message: a local notification at the chosen time that opens the chat at that
 * message (`message.reminder` → openFromPush). Nothing leaves the phone.
 *
 * 16 Nov (tester row 106): on Android builds with the native ringing alarm it rings like a call instead
 * (ringtone + full-screen alert with Snooze / Dismiss / Open in ExiWave, also when the app is closed);
 * older builds keep the notification below.
 */
export async function remindAboutMessage(key: string, messageId: string, at: Date, chatName: string, preview: string): Promise<void> {
  const perm = await Notifications.getPermissionsAsync()
  if (!perm.granted) {
    const asked = perm.canAskAgain ? await Notifications.requestPermissionsAsync() : perm
    if (!asked.granted) throw new Error(r8Now('r8.rem.failed'))
  }
  const id = `msgrem:${messageId}:${at.getTime()}`
  const text = preview.slice(0, 160)
  const link = messageReminderLink(key, messageId)
  if (link && ringingRemindersAvailable()) {
    const res = scheduleRingingReminder({ id, at, title: rExiNow('rexi.rem.messageTitle', { chat: chatName }), body: text, link })
    if (res !== 'failed') { useRound8Store.getState().addReminder({ id, key, messageId, at: at.getTime(), preview: text }); return }
  }
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title: r8Now('r8.rem.notifTitle', { chat: chatName }), body: text, sound: 'personal.wav', data: { type: 'message.reminder', key, messageId } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: styledChannel(CHANNELS.personal, useAppPrefs.getState().notifStyle) }
  })
  useRound8Store.getState().addReminder({ id, key, messageId, at: at.getTime(), preview: text })
}

export async function cancelMessageReminder(id: string): Promise<void> {
  cancelRingingReminder(id)
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
  useRound8Store.getState().removeReminder(id)
}
