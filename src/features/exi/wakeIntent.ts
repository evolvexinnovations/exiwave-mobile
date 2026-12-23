import { parseWakeLink } from './panelModel'
import { openExiPanel, exiPanelAvailable, cameFromBackground } from './panel/panelStore'

/**
 * "Hey Exi" while ExiWave is open (or in the background): show the floating panel over the CURRENT
 * screen instead of navigating to the Exi tab (tester rows 88/89).
 *
 * To be wired as expo-router's system-path hook — one new file, src/app/+native-intent.tsx:
 *     export { redirectWakePath as redirectSystemPath } from '../features/exi/wakeIntent'
 * Returning null for the wake link makes expo-router skip the navigation (expo-router/build/link/linking.js).
 * A cold start (initial) still goes to the Exi tab, which then opens the same panel over itself.
 * Every other link is returned unchanged. Never throws.
 */
export function redirectWakePath({ path, initial }: { path: string; initial: boolean }): string | null {
  try {
    if (initial || !exiPanelAvailable()) return path
    const w = parseWakeLink(path)
    if (!w) return path
    return openExiPanel({ wake: w.wake, native: w.native, fromBackground: w.wake && cameFromBackground(), t: w.t || undefined }) ? null : path
  } catch {
    return path
  }
}
