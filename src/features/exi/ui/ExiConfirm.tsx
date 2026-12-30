import { View, Pressable, Modal, Text } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { EXI } from './exiTheme'

/**
 * 12 Dec (owner): the confirmation before Clear this prompt / Clear chat. Cancel is the default (left, and the
 * back button / tapping outside), the destructive action is red and says exactly what it does.
 */
export function ExiConfirm({ visible, icon, title, body, confirmLabel, cancelLabel, onConfirm, onCancel }: {
  visible: boolean
  icon: keyof typeof Ionicons.glyphMap
  title: string
  body: string
  confirmLabel: string
  cancelLabel: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <Pressable onPress={onCancel} style={{ flex: 1, backgroundColor: 'rgba(2,3,12,0.62)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        {/* Swallow taps on the card so they don't count as "outside". */}
        <Pressable onPress={() => {}} accessibilityViewIsModal accessibilityRole="alert"
          style={{ width: '100%', maxWidth: 380, borderRadius: EXI.radius.lg, backgroundColor: EXI.surfaceRaised, borderWidth: 1, borderColor: EXI.border, padding: 20, gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,92,122,0.14)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={icon} size={22} color={EXI.danger} />
          </View>
          <Text style={{ color: EXI.text, fontSize: 18, fontWeight: '800' }}>{title}</Text>
          <Text style={{ color: EXI.muted, fontSize: 14, lineHeight: 20 }}>{body}</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
            <Pressable onPress={onCancel} accessibilityRole="button" accessibilityLabel={cancelLabel}
              style={({ pressed }) => [{ flex: 1, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: EXI.hairline }, pressed && { opacity: 0.75 }]}>
              <Text style={{ color: EXI.text, fontSize: 15, fontWeight: '700' }}>{cancelLabel}</Text>
            </Pressable>
            <Pressable onPress={onConfirm} accessibilityRole="button" accessibilityLabel={confirmLabel}
              style={({ pressed }) => [{ flex: 1, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: EXI.danger }, pressed && { opacity: 0.85 }]}>
              <Text numberOfLines={1} style={{ color: '#fff', fontSize: 15, fontWeight: '800' }}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
