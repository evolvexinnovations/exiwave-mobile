import { Alert, Linking } from 'react-native'
import * as Notifications from 'expo-notifications'
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition'
import { ExiWake } from '../../../modules/exi-wake'
import { lkNow } from '../../core/i18n/extra/look1221'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { tNow } from '../../core/i18n'
import { SPEECH_LANG } from './voice'
import { exiDeniedNow } from './useExiAvailable'

/**
 * 30 Dec (owner: "remove … Hey Exi wake word"): "Hey Exi" is not offered any more — its switch is gone from Exi's
 * options and set-up, and a phone that had it on stops listening. Flip to true to bring it back (code kept).
 */
export const HEY_EXI_OFFERED = false
import { voiceProblemNow } from '../../core/i18n/extra/exi1130'

/**
 * Turning "Hey Exi" on: microphone + notification permission, one-time ~40 MB offline model download,
 * then the listening service. Re-run `syncHeyExi()` whenever the app comes forward — Android won't let
 * a mic service start itself after a reboot, so the app restarts it on the next open.
 */
export async function enableHeyExi(onProgress?: (pct: number) => void): Promise<boolean> {
  if (!ExiWake.isSupported()) { Alert.alert(tNow('heyExi.notAvailable'), tNow('heyExi.androidOnly')); return false }
  const mic = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
  if (!mic.granted) { Alert.alert(tNow('heyExi.micNeeded'), tNow('heyExi.micBody')); return false }
  const notif = await Notifications.getPermissionsAsync()
  if (!notif.granted && notif.canAskAgain) await Notifications.requestPermissionsAsync()
  if (!ExiWake.isModelReady()) {
    const timer = setInterval(() => onProgress?.(Math.max(0, ExiWake.modelDownloadProgress())), 400)
    try { await ExiWake.downloadModel() }
    catch { clearInterval(timer); Alert.alert(tNow('heyExi.downloadFailed'), tNow('heyExi.downloadBody')); return false }
    clearInterval(timer); onProgress?.(100)
  }
  try {
    // false = no microphone permission after all (e.g. revoked meanwhile): say so, start nothing.
    if (ExiWake.start() === false) { Alert.alert(tNow('heyExi.micNeeded'), voiceProblemNow('permission')); return false }
  } catch { Alert.alert(tNow('heyExi.couldNotStart'), voiceProblemNow('init')); return false }
  useAppPrefs.getState().setHeyExi(true)
  return true
}

export function disableHeyExi() {
  useAppPrefs.getState().setHeyExi(false)
  ExiWake.stop()
}

/** Keep the service in step with the preference (call on app foreground). */
export function syncHeyExi() {
  if (!ExiWake.isSupported()) return
  // 30 Dec (owner): no Exi for this person (not picked in the beta) → "Hey Exi" doesn't listen.
  const want = HEY_EXI_OFFERED && useAppPrefs.getState().heyExi && !exiDeniedNow()
  // The service hears the request itself right after "Hey Exi": tell it which language to expect.
  try { ExiWake.setLanguage(SPEECH_LANG[useAppPrefs.getState().language] ?? 'en-IN') } catch { /* older build */ }
  try {
    if (want && !ExiWake.isRunning() && ExiWake.isModelReady()) ExiWake.start()
    if (!want && ExiWake.isRunning()) ExiWake.stop()
  } catch { /* e.g. refused in background — next foreground will retry */ }
}

/** The two Android settings that make a screen-off wake reliable. */
export function heyExiChecks(): { overlay: boolean; battery: boolean } {
  return { overlay: ExiWake.canDrawOverlays(), battery: ExiWake.isIgnoringBatteryOptimizations() }
}
/**
 * 21 Dec (tester row 8: Android said "Access denied for this app" and the switch was grey): Android 13+ locks
 * "Display over other apps" for apps installed from an APK file until the person allows restricted settings
 * on the App info page. Explain that first, with a button straight to App info; then open the setting.
 */
export function openOverlaySettings() {
  Alert.alert(lkNow('lk.ov.title'), lkNow('lk.ov.body'), [
    { text: lkNow('lk.ov.appInfo'), onPress: () => { void Linking.openSettings() } },
    { text: lkNow('lk.ov.continue'), onPress: () => { try { ExiWake.openOverlaySettings() } catch { void Linking.openSettings() } } }
  ])
}
export function requestBatteryExemption() { try { ExiWake.requestIgnoreBatteryOptimizations() } catch { void Linking.openSettings() } }
