import { create } from 'zustand'
import { Alert, Modal, Pressable, View, type AlertButton } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Txt } from './components'
import { useTheme } from './theme'

/**
 * 17 Dec (tester TC14 / TC15): Android's system alert shows at most THREE buttons and, unless told otherwise, can't be
 * closed with Back — any menu with more choices silently lost its last ones (e.g. "Remove from circle" and Cancel),
 * and the screen looked frozen. `optionsAlert` has the same arguments as Alert.alert: up to three buttons it IS the
 * system alert (closable with Back), more than three open this sheet with every choice.
 */
type Req = { title: string; message?: string; buttons: AlertButton[] }
const useOptions = create<{ req: Req | null; show: (r: Req) => void; close: () => void }>((set) => ({
  req: null,
  show: (req) => set({ req }),
  close: () => set({ req: null })
}))

/** Most buttons the system alert can show on Android. */
export const SYSTEM_ALERT_MAX = 3

export function optionsAlert(title: string, message: string | undefined, buttons: AlertButton[]): void {
  if (buttons.length <= SYSTEM_ALERT_MAX) { Alert.alert(title, message, buttons, { cancelable: true }); return }
  useOptions.getState().show({ title, message, buttons })
}

/** Mounted once at the root. */
export function OptionsAlertHost() {
  const req = useOptions((s) => s.req)
  const close = useOptions((s) => s.close)
  const t = useTheme()
  const insets = useSafeAreaInsets()
  if (!req) return null
  const cancel = req.buttons.find((b) => b.style === 'cancel')
  const dismiss = () => { close(); cancel?.onPress?.() }
  // Choices first, Cancel last (as on iOS).
  const ordered = [...req.buttons.filter((b) => b.style !== 'cancel'), ...(cancel ? [cancel] : [])]
  return (
    <Modal visible transparent animationType="slide" onRequestClose={dismiss} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={dismiss} accessibilityRole="button" accessibilityLabel={cancel?.text ?? 'Close'} />
      <View style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 8, paddingBottom: insets.bottom + 10 }}>
        <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginBottom: 8 }} />
        {!!req.title && <Txt weight="800" size="lg" numberOfLines={2} style={{ paddingHorizontal: 20 }}>{req.title}</Txt>}
        {!!req.message && <Txt size="sm" muted style={{ paddingHorizontal: 20, paddingTop: 2 }}>{req.message}</Txt>}
        <View style={{ height: 8 }} />
        {ordered.map((b, i) => (
          <Pressable key={`${i}-${b.text}`} onPress={() => { close(); b.onPress?.() }} accessibilityRole="button"
            style={({ pressed }) => [{ paddingHorizontal: 20, paddingVertical: 15 }, b.style === 'cancel' && { borderTopWidth: 1, borderTopColor: t.colors.border, marginTop: 4 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <Txt weight={b.style === 'cancel' ? '700' : '600'} color={b.style === 'destructive' ? t.colors.danger : b.style === 'cancel' ? t.colors.textMuted : undefined}
              style={b.style === 'cancel' ? { textAlign: 'center' } : undefined}>{b.text}</Txt>
          </Pressable>
        ))}
      </View>
    </Modal>
  )
}
