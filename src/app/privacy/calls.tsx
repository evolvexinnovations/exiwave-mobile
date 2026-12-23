import { View, ScrollView, Switch, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useR8T } from '../../core/i18n/extra/round8more'
import { useR8Prefs } from '../../features/security/r8Prefs'

/** Settings → Privacy → Calls: silence unknown callers, and who can call me. */
export default function PrivacyCalls() {
  const t = useTheme()
  const r8 = useR8T()
  const router = useRouter()
  const silence = useR8Prefs((s) => s.silenceUnknown)
  const setSilence = useR8Prefs((s) => s.setSilenceUnknown)
  return (
    <Screen>
      <Header title={r8('r8.sil.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <View style={{ padding: t.spacing.md, gap: 6 }}>
            <Row>
              <Ionicons name="notifications-off-outline" size={20} color={t.colors.textMuted} />
              <Txt weight="600" style={{ flex: 1 }}>{r8('r8.sil.silence')}</Txt>
              <Switch value={silence} onValueChange={setSilence} trackColor={{ true: t.colors.primary }} accessibilityLabel={r8('r8.sil.silence')} />
            </Row>
            <Txt size="xs" muted style={{ marginLeft: 32 }}>{r8('r8.sil.hint')}</Txt>
          </View>
          <Divider />
          <Pressable onPress={() => router.push('/privacy/call' as never)} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <Row>
              <Ionicons name="call-outline" size={20} color={t.colors.textMuted} />
              <Txt weight="600" style={{ flex: 1 }}>{r8('r8.sil.whoCanCall')}</Txt>
              <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
            </Row>
          </Pressable>
        </Card>
      </ScrollView>
    </Screen>
  )
}
