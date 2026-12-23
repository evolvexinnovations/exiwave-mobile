import { Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

/**
 * Full-screen game sheets (setup, friend picker, challenge, solo setup) — tester row 103: on Android the sheet is
 * drawn edge-to-edge, so its header slid under the status bar and the Start button under the navigation bar.
 * The Modal is made explicitly edge-to-edge (same on every Android version) and padded by the system bars.
 * iOS page sheets already sit below the status bar, so only the bottom (home indicator) is padded there.
 */
export const SHEET_MODAL_PROPS = Platform.OS === 'android' ? { statusBarTranslucent: true, navigationBarTranslucent: true } : {}

export function useSheetInsets(): { paddingTop: number; paddingBottom: number } {
  const insets = useSafeAreaInsets()
  return { paddingTop: Platform.OS === 'android' ? insets.top : 0, paddingBottom: insets.bottom }
}
