/**
 * ExiScan — hand a scanned UPI link to a UPI app. One interface, two platforms:
 *  - Android: the ExiCalls native module asks Android which installed apps open upi:// (intent resolution,
 *    <queries> in the manifest) and opens the ORIGINAL link in the picked app or the system chooser.
 *  - iOS: no system UPI chooser exists. Known UPI apps with a documented URL scheme are offered only when
 *    the phone says they're installed (canOpenURL), plus the generic upi:// handler if one is registered.
 *
 * The link passed on is exactly what was scanned (iOS: same query string, the app's own prefix). Nothing is
 * stored, logged or sent anywhere; "launched" means the app opened — never that a payment happened.
 */
import { Linking, Platform } from 'react-native'
import { ExiCalls } from '../../../modules/exi-calls'
import { IOS_UPI_APPS, iosHandoffUrl } from './upi'

export type UpiApp = { id: string; label: string; icon: string | null }
export type UpiLaunchOutcome = 'launched' | 'noApp' | 'unavailable' | 'failed'

/** iOS id for "whichever app iOS opens upi:// links in". */
export const IOS_GENERIC_ID = 'upi'

export interface UpiLauncher {
  /** Installed UPI apps for this link (may be empty). */
  listApps(original: string): Promise<UpiApp[]>
  /** Android: can show the system chooser (several apps) — the "Choose with Android" option. */
  readonly hasSystemChooser: boolean
  /** appId null = system chooser (Android) / default handler (iOS). */
  launch(original: string, appId: string | null, chooserTitle: string): Promise<UpiLaunchOutcome>
}

const android: UpiLauncher = {
  hasSystemChooser: true,
  async listApps(original) {
    try {
      const list = ExiCalls.upiApps(original)
      return Array.isArray(list) ? list.filter((a) => a && typeof a.id === 'string' && typeof a.label === 'string') : []
    } catch {
      return []
    }
  },
  async launch(original, appId, chooserTitle) {
    const r = ExiCalls.launchUpi(original, appId ?? '', chooserTitle)
    if (r === 'launched' || r === 'noApp' || r === 'unavailable') return r
    // An older installed build without the native hand-off: let Android route the link itself.
    if (appId === null) {
      try { await Linking.openURL(original); return 'launched' } catch { return 'noApp' }
    }
    return 'failed'
  }
}

const ios: UpiLauncher = {
  hasSystemChooser: false,
  async listApps() {
    const out: UpiApp[] = []
    for (const a of IOS_UPI_APPS) {
      try { if (await Linking.canOpenURL(a.probe)) out.push({ id: a.id, label: a.label, icon: null }) } catch { /* not installed / not declared */ }
    }
    try { if (await Linking.canOpenURL('upi://pay')) out.push({ id: IOS_GENERIC_ID, label: '', icon: null }) } catch { /* none */ }
    return out
  },
  async launch(original, appId) {
    const app = IOS_UPI_APPS.find((a) => a.id === appId)
    const url = app ? iosHandoffUrl(original, app.prefix) : original
    if (!url) return 'failed'
    try {
      if (!(await Linking.canOpenURL(app ? app.probe : 'upi://pay'))) return app ? 'unavailable' : 'noApp'
      await Linking.openURL(url)
      return 'launched'
    } catch {
      return 'failed'
    }
  }
}

const none: UpiLauncher = {
  hasSystemChooser: false,
  listApps: async () => [],
  launch: async () => 'noApp'
}

export const upiLauncher: UpiLauncher = Platform.OS === 'android' ? android : Platform.OS === 'ios' ? ios : none
