import { Platform, Linking } from 'react-native'
import * as Notifications from 'expo-notifications'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { CHANNELS, createAndroidChannels } from '../../core/push/push'
import { exiNow } from '../../core/i18n/extra/exi'
import { remindersApi } from '../../modules/lists'
import type { ReminderView } from '../../modules/types'
import { dateTimeLabel } from '../../shared/time'
import { rExiNow } from '../../core/i18n/extra/r1116Exi'
import { exactAlarmStepNeeded } from '../reminders/ringReadiness'
import { canRingExactly, ringingRemindersAvailable, scheduleRingingReminder, cancelRingingReminder, scheduledRingingReminders } from '../reminders/nativeAlarm'
import { exiReminderAlarmId, exiReminderLink, shouldRing } from '../reminders/ringingModel'

/**
 * Exi alarms ring from the phone itself. Whenever an ALARM reminder is created / updated / cancelled
 * (from an Exi action card or the Reminders screen) we schedule or cancel an EXACT local notification
 * on the `alarms` channel (ringtone, MAX importance, bypasses DND), so it rings even if the server
 * push is late or the phone is offline. The server's `reminder.alarm` push is the backstop.
 *
 * reminderId → local notification id lives in AsyncStorage so a later update/cancel finds it.
 *
 * 16 Nov (tester row 106): on Android builds with the native ringing alarm (ReminderAlarm.kt), EVERY
 * scheduled reminder — not just ALARMs — rings like a call at its time: ringtone + full-screen alert with
 * Snooze / Dismiss / Open in ExiWave, also when the app is closed. The map then holds `native:<ms>`.
 * Without it (older APK, iOS) ALARMs keep the expo-notifications alarm below and plain reminders the
 * server's push, as before.
 */
const NATIVE = 'native:'
const KEY = 'exiwave.exi.alarms'

type AlarmMap = Record<string, string>

async function readMap(): Promise<AlarmMap> {
  try { const raw = await AsyncStorage.getItem(KEY); return raw ? (JSON.parse(raw) as AlarmMap) : {} } catch { return {} }
}
async function writeMap(m: AlarmMap) { try { await AsyncStorage.setItem(KEY, JSON.stringify(m)) } catch { /* ignore */ } }

function fireDate(r: ReminderView): Date | null {
  const d = new Date(r.at || r.dueAt)
  return isNaN(d.getTime()) ? null : d
}

/** Schedule (or reschedule) the exact local alarm for an ALARM reminder. No-op for plain reminders. */
export async function syncLocalAlarm(r: ReminderView): Promise<void> {
  const ring = ringingRemindersAvailable()
  const due = shouldRing(r, Date.now())
  if (!due || (r.kind !== 'ALARM' && !ring)) { await cancelLocalAlarm(r.id); return }
  const map = await readMap()
  if (ring) {
    if (map[r.id] && !map[r.id].startsWith(NATIVE)) await Notifications.cancelScheduledNotificationAsync(map[r.id]).catch(() => {})
    const res = scheduleRingingReminder({
      id: exiReminderAlarmId(r.id), at: due,
      title: r.label || (r.kind === 'ALARM' ? exiNow('exi.alarm') : rExiNow('rexi.rem.reminder')),
      body: dateTimeLabel(due.toISOString()),
      link: exiReminderLink(r.id)
    })
    if (res !== 'failed') { map[r.id] = `${NATIVE}${due.getTime()}`; await writeMap(map); return }
    delete map[r.id]
    if (r.kind !== 'ALARM') { await writeMap(map); return } // plain reminder: the server's push still comes
  }
  const when = fireDate(r)
  if (!when || when.getTime() <= Date.now() + 1000) { await cancelLocalAlarm(r.id); return }
  if (map[r.id] && !map[r.id].startsWith(NATIVE)) await Notifications.cancelScheduledNotificationAsync(map[r.id]).catch(() => {})
  try {
    await createAndroidChannels()
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: r.label || exiNow('exi.alarm'),
        body: exiNow('exi.alarmBody'),
        sound: Platform.OS === 'ios' ? 'ringtone.wav' : undefined,
        priority: Notifications.AndroidNotificationPriority.MAX,
        interruptionLevel: 'timeSensitive',
        sticky: false,
        data: { type: 'reminder.alarm', reminderId: r.id, kind: 'ALARM', local: true }
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId: CHANNELS.alarms }
    })
    map[r.id] = id
    await writeMap(map)
  } catch { /* the push from the server still rings */ }
}

export async function cancelLocalAlarm(reminderId: string): Promise<void> {
  const map = await readMap()
  const id = map[reminderId]
  if (!id) return
  if (id.startsWith(NATIVE)) cancelRingingReminder(exiReminderAlarmId(reminderId))
  else await Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
  delete map[reminderId]
  await writeMap(map)
}

/** Reconcile the local alarms with the server's list (call after fetching reminders). */
export async function syncLocalAlarms(all: ReminderView[]): Promise<void> {
  const ring = ringingRemindersAvailable()
  const alive = new Set(all.filter((r) => (r.kind === 'ALARM' || ring) && r.state === 'SCHEDULED').map((r) => r.id))
  const map = await readMap()
  for (const rid of Object.keys(map)) if (!alive.has(rid)) await cancelLocalAlarm(rid)
  // Ringing alarms the phone still holds for reminders that are gone (cancelled elsewhere, or never mapped).
  if (ring) for (const nid of scheduledRingingReminders()) if (nid.startsWith('exi:') && !alive.has(nid.slice(4))) cancelRingingReminder(nid)
  for (const r of all) {
    if (!alive.has(r.id)) continue
    const have = map[r.id]
    const due = shouldRing(r, Date.now())
    // Missing, or a recurring reminder whose next time moved on, or an expo alarm to upgrade to the ringing one.
    const stale = !have || (ring && (!have.startsWith(NATIVE) || (due != null && have !== `${NATIVE}${due.getTime()}`)))
    if (stale) await syncLocalAlarm(r)
  }
}

/** Fetch the scheduled reminders and reconcile (app start / foreground). Silent on failure. */
let lastReconcile = 0
/** 29 Dec: at most once a minute — a screen flipping between hidden and shown must not repeat the request. */
export async function reconcileAlarms(): Promise<void> {
  const now = Date.now()
  if (now - lastReconcile < 60_000) return
  lastReconcile = now
  try { const page = await remindersApi.list('SCHEDULED', 0, 200); await syncLocalAlarms(page.items) } catch { /* offline — next time */ }
}

/**
 * Android 12+ needs the user's one-time OK for exact alarms (the system "Alarms & reminders" page).
 * expo-notifications has no query for it, so we open the page when asked; on failure fall back to
 * the app's settings. Returns false when the page could not be opened (the caller explains).
 */
export async function openExactAlarmSettings(): Promise<boolean> {
  if (Platform.OS !== 'android' || (Platform.Version as number) < 31) return true
  try { await Linking.sendIntent('android.settings.REQUEST_SCHEDULE_EXACT_ALARM'); return true } catch { /* fall through */ }
  try { await Linking.openSettings(); return true } catch { return false }
}

/** Does the "Allow exact alarms" step still apply? Reads the real permission where the build can. */
export function exactAlarmSettingNeeded(askedBefore = false): boolean {
  if (Platform.OS !== 'android') return false
  return exactAlarmStepNeeded(Number(Platform.Version) || 0, ringingRemindersAvailable(), canRingExactly(), askedBefore)
}
