import { Platform, Linking } from 'react-native'
import * as Notifications from 'expo-notifications'
import { ringingRemindersAvailable, canRingExactly, canShowFullScreenAlert, openReminderSettings } from './nativeAlarm'
import { ringIssue, type RingFacts, type RingIssue } from './ringReadiness'

/**
 * Phone-side checks for "a reminder made with Hey Exi rings like a call" (tester row 41, 23 Nov):
 * the native ringing alarm exists, notifications / exact alarms / full-screen alerts are allowed.
 * Never throws; on anything unexpected it reports "fine" rather than nagging.
 */
export async function ringFacts(): Promise<RingFacts> {
  const android = Platform.OS === 'android'
  if (!android) return { android, available: true, notifications: true, exact: true, fullScreen: true }
  const available = ringingRemindersAvailable()
  let notifications = true
  try { notifications = (await Notifications.getPermissionsAsync()).granted } catch { notifications = true }
  const sdk = typeof Platform.Version === 'number' ? Platform.Version : 0
  return {
    android, available, notifications,
    exact: !available || sdk < 31 ? true : canRingExactly(),
    fullScreen: !available || sdk < 34 ? true : canShowFullScreenAlert()
  }
}

export async function currentRingIssue(): Promise<RingIssue | null> {
  try { return ringIssue(await ringFacts()) } catch { return null }
}

/** Take the person to the right switch. Resolves when the settings page was opened (or asked). */
export async function fixRingIssue(issue: RingIssue): Promise<void> {
  try {
    if (issue === 'notifications') {
      const p = await Notifications.getPermissionsAsync()
      if (!p.granted && p.canAskAgain) { await Notifications.requestPermissionsAsync(); return }
      await Linking.openSettings(); return
    }
    if (issue === 'exact' || issue === 'fullScreen') {
      if (openReminderSettings(issue)) return
      if (issue === 'exact') { try { await Linking.sendIntent('android.settings.REQUEST_SCHEDULE_EXACT_ALARM'); return } catch { /* fall through */ } }
      await Linking.openSettings(); return
    }
    if (issue === 'old') await Linking.openURL('market://details?id=com.evolvex.exiwave').catch(() => {})
  } catch { /* nothing more to do */ }
}
