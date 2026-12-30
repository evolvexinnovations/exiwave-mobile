import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { useAuthStore } from '../../core/auth/authStore'
import { useParT } from '../../core/i18n/extra/parity'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'

/**
 * 30 Dec (owner): switching to the other saved account goes straight into it. While its chats and session load, this
 * covers the screen ("Switching to Swetha…") — the "Continue with phone" screen no longer shows in between.
 */
export function SwitchingOverlay() {
  const status = useAuthStore((s) => s.status)
  const to = useAuthStore((s) => s.switchingTo)
  const par = useParT()
  const t = useTheme()
  if (status !== 'switching') return null
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.bg, alignItems: 'center', justifyContent: 'center', gap: 16, zIndex: 1000, elevation: 1000 }]}
      accessibilityLiveRegion="polite" accessibilityRole="progressbar">
      <ActivityIndicator color={t.colors.primary} size="large" />
      <Txt weight="700">{par('par.acc.switching', { name: to || '…' })}</Txt>
    </View>
  )
}
