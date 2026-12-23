import { Alert, Platform, Linking } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { ExiWake } from '../../../modules/exi-wake'
import { canShowFullScreenAlert, openReminderSettings } from '../reminders/nativeAlarm'
import { c30Now } from '../../core/i18n/extra/chat1130'
import { closedCallsNeed, type ClosedCallFacts, type ClosedCallNeed } from './closedCallsModel'
import { ExiCalls } from '../../../modules/exi-calls'

/**
 * 17 Dec (tester TC44): calls must ring with ExiWave closed. The phone side is native (ExiCallMessagingService →
 * IncomingCallService), but Android only lets it run if ExiWave isn't held back by battery saving, and Android 14+
 * only shows the full-screen call if that's allowed. Most phones also need "Autostart" (Xiaomi, Oppo, Vivo, Realme,
 * OnePlus…). Ask once, at a calm moment after sign-in; Settings → Notifications → "Calls & notifications check"
 * shows the same and can fix it later.
 */
/** One ask per thing (each once, at most one per launch): 18 Dec added "Display over other apps". */
const ASKED = (k: ClosedCallNeed) => `exi.closedCalls.asked.${k}`

export function closedCallFacts(): ClosedCallFacts {
  return {
    battery: (() => { try { return ExiWake.isIgnoringBatteryOptimizations() } catch { return true } })(),
    overlay: (() => { try { return ExiCalls.canOpenOverApps() } catch { return true } })(),
    fullScreen: (() => { try { return canShowFullScreenAlert() } catch { return true } })()
  }
}

export async function offerClosedCallsSetup(): Promise<void> {
  if (Platform.OS !== 'android') return
  try {
    const asked = new Set<ClosedCallNeed>()
    // The battery ask of 17 Dec used the old key.
    if (await AsyncStorage.getItem('exi.closedCalls.asked.v1')) asked.add('battery')
    for (const k of ['battery', 'overlay', 'fullScreen'] as ClosedCallNeed[]) if (await AsyncStorage.getItem(ASKED(k))) asked.add(k)
    const need = closedCallsNeed(closedCallFacts(), asked)
    if (!need) return
    await AsyncStorage.setItem(ASKED(need), '1')
    const title = need === 'overlay' ? c30Now('c30.cc.overlay.title') : need === 'fullScreen' ? c30Now('c30.cc.full.title') : c30Now('c30.cc.title')
    const body = need === 'overlay' ? c30Now('c30.cc.overlay.body') : need === 'fullScreen' ? c30Now('c30.cc.full.body') : c30Now('c30.cc.body')
    Alert.alert(title, body, [
      { text: c30Now('c30.cc.later'), style: 'cancel' },
      { text: c30Now('c30.cc.allow'), onPress: () => {
        if (need === 'battery') { try { ExiWake.requestIgnoreBatteryOptimizations() } catch { void Linking.openSettings() } }
        else if (need === 'overlay') { if (!ExiCalls.openOverAppsSettings()) void Linking.openSettings() }
        else if (!openReminderSettings('fullScreen')) void Linking.openSettings()
      } }
    ], { cancelable: true })
  } catch { /* never in the way of the app */ }
}
