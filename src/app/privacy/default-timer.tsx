import { View, ScrollView, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useT, type StringKey } from '../../core/i18n'
import { useR8T } from '../../core/i18n/extra/round8chat'
import { useChatPrefs, setDefaultMessageTimer } from '../../features/chat/chatPrefs'
import { DEFAULT_TIMER_OPTIONS } from '../../features/chat/round8Model'

const LABEL: Record<number, StringKey> = { 0: 'disappear.off', [24 * 3600]: 'disappear.24h', [7 * 24 * 3600]: 'disappear.7d', [90 * 24 * 3600]: 'disappear.90d' }

/** Privacy → Default message timer: new chats you start get this disappearing timer. */
export default function DefaultTimer() {
  const t = useTheme()
  const tr = useT()
  const r8 = useR8T()
  const router = useRouter()
  const current = useChatPrefs((s) => s.defaultTimer ?? 0)
  return (
    <Screen>
      <Header title={r8('r8.dt.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 40 }}>
        <Row gap={12} style={{ alignItems: 'flex-start' }}>
          <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="timer-outline" size={24} color={t.colors.primary} />
          </View>
          <Txt muted size="sm" style={{ flex: 1 }}>{r8('r8.dt.hint')}</Txt>
        </Row>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {DEFAULT_TIMER_OPTIONS.map((s, i) => (
            <View key={s}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => setDefaultMessageTimer(s)} accessibilityRole="radio" accessibilityState={{ checked: current === s }}
                style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row gap={12}>
                  <Ionicons name={current === s ? 'radio-button-on' : 'radio-button-off'} size={22} color={current === s ? t.colors.primary : t.colors.textFaint} />
                  <Txt weight="600" style={{ flex: 1 }}>{tr(LABEL[s])}</Txt>
                </Row>
              </Pressable>
            </View>
          ))}
        </Card>
        <Txt faint size="xs" style={{ textAlign: 'center', paddingHorizontal: 20 }}>{r8('r8.dt.footer')}</Txt>
      </ScrollView>
    </Screen>
  )
}
