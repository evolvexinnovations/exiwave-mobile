import { Platform, View } from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../../ui/theme'
import { sheetPadding } from './sheetPad'

/**
 * Body of a full-screen game sheet (inside `<Modal {...SHEET_MODAL_PROPS}>`). A Modal is its own native window, so
 * the app-level safe-area values can be wrong in it (tester rows 37/38: header under the status bar, Start button
 * under the navigation bar). A SafeAreaProvider INSIDE the modal measures the bars of the modal window itself.
 */
export function GameSheetFrame({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaProvider style={{ flex: 1 }}>
      <SheetBody>{children}</SheetBody>
    </SafeAreaProvider>
  )
}

function SheetBody({ children }: { children: React.ReactNode }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  return <View style={{ flex: 1, backgroundColor: t.colors.bg, ...sheetPadding(Platform.OS, insets) }}>{children}</View>
}
