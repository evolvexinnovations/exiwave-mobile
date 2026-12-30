import { Platform } from 'react-native'
import { rExiNow } from '../../core/i18n/extra/r1116Exi'
import { parseScheduleResult, type RingSchedule } from './ringingModel'

/**
 * JS side of the Android "reminder rings like a call" alarm (modules/exi-calls/.../ReminderAlarm.kt):
 * at the time, the phone's ringtone plays and a full-screen alert shows the title and time with
 * Snooze 10 min / Dismiss / Open in ExiWave — also when ExiWave is closed or another app is open.
 *
 * Installed builds without that native code (older APKs, iOS) report `available() === false`; callers
 * then keep using the expo-notifications reminder they used before. Nothing here ever throws.
 */
type Native = {
  scheduleReminderAlarm?: (id: string, atMs: number, title: string, body: string, link: string, labelsJson: string) => string
  cancelReminderAlarm?: (id: string) => boolean
  canScheduleExactAlarms?: () => boolean
  stopReminderRinging?: () => boolean
  scheduledReminderAlarms?: () => string[]
  /** ExiCallsModule.kt (Android 14+: may full-screen intents show?). */
  canUseFullScreen?: () => boolean
  /** ReminderAlarm.kt (23 Nov): open the app's own "Alarms & reminders" / "Full-screen notifications" page. */
  openReminderSettings?: (which: string) => boolean
}

let native: Native | null | undefined
function mod(): Native | null {
  if (native !== undefined) return native
  native = null
  if (Platform.OS !== 'android') return native
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = (require('expo-modules-core') as typeof import('expo-modules-core')).requireNativeModule<Native>('ExiCalls')
    if (m && typeof m.scheduleReminderAlarm === 'function') native = m
  } catch { native = null }
  return native
}

/** Does this build have the ringing reminder alarm? */
export function ringingRemindersAvailable(): boolean { return !!mod() }

/** Exact alarms allowed (Android 12+ "Alarms & reminders")? Without it reminders may ring a few minutes late. */
export function canRingExactly(): boolean {
  try { return mod()?.canScheduleExactAlarms?.() ?? false } catch { return false }
}

function labels(): string {
  return JSON.stringify({
    snooze: rExiNow('rexi.rem.snooze'), dismiss: rExiNow('rexi.rem.dismiss'), open: rExiNow('rexi.rem.open'),
    channel: rExiNow('rexi.rem.channel'), reminder: rExiNow('rexi.rem.reminder')
  })
}

/**
 * Ring at `at`. `body` is the line under the title (e.g. the scheduled time or the message preview);
 * `link` is the exiwave:// address "Open in ExiWave" goes to. Returns 'failed' when unavailable.
 */
export function scheduleRingingReminder(opts: { id: string; at: Date; title: string; body: string; link: string }): RingSchedule {
  const m = mod()
  if (!m?.scheduleReminderAlarm) return 'failed'
  try { return parseScheduleResult(m.scheduleReminderAlarm(opts.id, opts.at.getTime(), opts.title, opts.body, opts.link, labels())) } catch { return 'failed' }
}

export function cancelRingingReminder(id: string): void {
  try { mod()?.cancelReminderAlarm?.(id) } catch { /* ignore */ }
}

/** Ids of the ringing alarms the phone holds (to reconcile with the server's list). */
export function scheduledRingingReminders(): string[] {
  try { const v = mod()?.scheduledReminderAlarms?.(); return Array.isArray(v) ? v : [] } catch { return [] }
}

/** Silence a reminder that's ringing now (e.g. the app opened from it). */
export function stopReminderRinging(): void {
  try { mod()?.stopReminderRinging?.() } catch { /* ignore */ }
}

/** Android 14+: may the reminder's full-screen alert show over other apps / the lock screen? */
export function canShowFullScreenAlert(): boolean {
  try { return mod()?.canUseFullScreen?.() ?? true } catch { return true }
}

/**
 * Open this app's own settings page for 'exact' alarms or 'fullScreen' alerts. Builds before 23 Nov
 * don't have the native helper: returns false and the caller falls back to the system list / app info.
 */
export function openReminderSettings(which: 'exact' | 'fullScreen'): boolean {
  try { return mod()?.openReminderSettings?.(which) ?? false } catch { return false }
}
