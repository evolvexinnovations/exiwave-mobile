import { Modal, Pressable, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useQGroupT } from '../../core/i18n/extra/qa1109Group'

export type MemberAction = { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; danger?: boolean; onPress: () => void }

/**
 * Group Info → tap a member: Message / Make admin / Remove. A real bottom sheet instead of Alert.alert:
 * on Android an Alert with buttons is NOT cancelable by the back button or the swipe-back gesture
 * (cancelable defaults to false) and only shows 3 of the 4 buttons, so the dialog looked stuck. This
 * closes on back / swipe-back (Modal onRequestClose), on a tap outside and on Cancel.
 */
export function MemberActionSheet({ title, actions, onClose }: { title: string | null; actions: MemberAction[]; onClose: () => void }) {
  const t = useTheme()
  const q = useQGroupT()
  const visible = title !== null
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} accessibilityViewIsModal style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingBottom: 28, borderWidth: 1, borderColor: t.colors.glassBorder }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginBottom: 10 }} />
          {!!title && <Txt weight="800" size="lg" numberOfLines={1} style={{ paddingHorizontal: 20, paddingBottom: 8 }}>{title}</Txt>}
          {actions.map((a) => (
            <Pressable key={a.key} onPress={() => { onClose(); a.onPress() }} accessibilityRole="button" style={({ pressed }) => [{ paddingHorizontal: 20, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row gap={16}>
                <Ionicons name={a.icon} size={22} color={a.danger ? t.colors.danger : t.colors.textMuted} />
                <Txt weight="600" color={a.danger ? t.colors.danger : undefined} style={{ flex: 1 }} numberOfLines={1}>{a.label}</Txt>
              </Row>
            </Pressable>
          ))}
          <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [{ paddingHorizontal: 20, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <Row gap={16}>
              <Ionicons name="close" size={22} color={t.colors.textMuted} />
              <Txt weight="600">{q('qgroup.cancel')}</Txt>
            </Row>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
