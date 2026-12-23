import { View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useTheme } from '../../ui/theme'
import { useChatPrefs } from '../chat/chatPrefs'
import { useRChat23T } from '../../core/i18n/extra/r1123Chat'

/**
 * Timer badge on a chat's avatar in the Chats list while disappearing messages are on (tester round 23 Nov, row 64),
 * like WhatsApp. Put it inside a wrapper around the avatar; it pins itself to the avatar's bottom-right corner.
 * Renders nothing when the chat has no timer.
 */
export function DisappearingBadge({ chatKey, size }: { chatKey: string; size: number }) {
  const t = useTheme()
  const r = useRChat23T()
  const on = useChatPrefs((s) => (s.disappearing[chatKey] ?? 0) > 0)
  if (!on) return null
  const d = Math.max(18, Math.round(size * 0.36))
  return (
    <View accessible accessibilityLabel={r('rc23.dm.badge')} pointerEvents="none"
      style={{ position: 'absolute', right: -2, bottom: -2, width: d, height: d, borderRadius: d / 2, backgroundColor: t.colors.primary, borderWidth: 2, borderColor: t.colors.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="timer" size={Math.round(d * 0.6)} color="#fff" />
    </View>
  )
}

/** The avatar with the timer badge on it: `<WithDisappearingBadge chatKey={conv.key} size={56}>{avatar}</WithDisappearingBadge>`. */
export function WithDisappearingBadge({ chatKey, size, children }: { chatKey: string; size: number; children: React.ReactNode }) {
  return (
    <View style={{ width: size, height: size }}>
      {children}
      <DisappearingBadge chatKey={chatKey} size={size} />
    </View>
  )
}
