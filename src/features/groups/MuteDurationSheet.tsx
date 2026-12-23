import { useState } from 'react'
import { Modal, Pressable, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useChatPrefs } from '../chat/chatPrefs'
import { useQGroupT, type QGroupKey } from '../../core/i18n/extra/qa1109Group'
import { MUTE_OPTIONS, DEFAULT_MUTE_OPTION, muteHours, type MuteOptionId } from './groupModel'

const LABEL: Record<MuteOptionId, QGroupKey> = { '8h': 'qgroup.mute.8h', '1w': 'qgroup.mute.1w', always: 'qgroup.mute.always' }

/**
 * WhatsApp's "Mute notifications" dialog: 8 hours · 1 week · Always side by side in ONE row, exactly one
 * selected (radio), the selected one clearly highlighted, then Cancel / OK. Back / swipe-back closes it.
 * Muting is stored in chatPrefs.mutedUntil, which chatSync sends to the server (PATCH /chat-settings/{key})
 * so the user's other devices — and the server's push filter — follow.
 */
export function MuteDurationSheet({ chatKey, visible, onClose, onMuted }: { chatKey: string; visible: boolean; onClose: () => void; onMuted?: (id: MuteOptionId) => void }) {
  const t = useTheme()
  const q = useQGroupT()
  const mute = useChatPrefs((s) => s.mute)
  const [choice, setChoice] = useState<MuteOptionId>(DEFAULT_MUTE_OPTION)
  const confirm = () => { mute(chatKey, muteHours(choice)); onClose(); onMuted?.(choice) }

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose} onShow={() => setChoice(DEFAULT_MUTE_OPTION)}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'center', padding: 24 }}>
        <Pressable onPress={() => {}} accessibilityViewIsModal style={{ backgroundColor: t.colors.card, borderRadius: 22, padding: 20, gap: 14, borderWidth: 1, borderColor: t.colors.glassBorder }}>
          <Txt weight="800" size="lg">{q('qgroup.mute.title')}</Txt>
          <Txt size="sm" muted>{q('qgroup.mute.body')}</Txt>
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8 }}>
            {MUTE_OPTIONS.map((o) => {
              const on = choice === o.id
              return (
                <Pressable key={o.id} onPress={() => setChoice(o.id)} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }} accessibilityLabel={q(LABEL[o.id])}
                  style={({ pressed }) => [{ flex: 1, minHeight: 72, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', gap: 6,
                    borderWidth: on ? 2 : 1, borderColor: on ? t.colors.primary : t.colors.border, backgroundColor: on ? t.colors.accentSoft : t.colors.surface }, pressed && { opacity: 0.8 }]}>
                  <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? t.colors.primary : t.colors.textFaint} />
                  <Txt size="sm" weight={on ? '800' : '600'} color={on ? t.colors.primary : t.colors.text} numberOfLines={2} style={{ textAlign: "center" }}>{q(LABEL[o.id])}</Txt>
                </Pressable>
              )
            })}
          </View>
          <Row style={{ justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <Pressable onPress={onClose} accessibilityRole="button" hitSlop={6} style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Txt weight="700" color={t.colors.primary}>{q('qgroup.cancel')}</Txt>
            </Pressable>
            <Pressable onPress={confirm} accessibilityRole="button" hitSlop={6} style={({ pressed }) => [{ paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10, backgroundColor: t.colors.primary }, pressed && { opacity: 0.85 }]}>
              <Txt weight="800" color="#fff">{q('qgroup.ok')}</Txt>
            </Pressable>
          </Row>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
