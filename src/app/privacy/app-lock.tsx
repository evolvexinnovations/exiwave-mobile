import { View, ScrollView, Pressable, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useR8T, type R8Key } from '../../core/i18n/extra/round8more'
import { useR8Prefs } from '../../features/security/r8Prefs'
import { APP_LOCK_MODES, type AppLockMode } from '../../features/security/appLockModel'
import { promptOnce, deviceCanAuthenticate } from '../../core/chatLock'

const LABEL: Record<AppLockMode, R8Key> = { off: 'r8.al.off', immediately: 'r8.al.immediately', '1m': 'r8.al.1m', '30m': 'r8.al.30m' }

/** Settings → Privacy → App lock: off / immediately / after 1 min / after 30 min. */
export default function AppLockSettings() {
  const t = useTheme()
  const r8 = useR8T()
  const router = useRouter()
  const mode = useR8Prefs((s) => s.appLock)
  const setMode = useR8Prefs((s) => s.setAppLock)

  async function choose(m: AppLockMode) {
    if (m === mode) return
    // Turning it on (or changing it) needs the phone's own lock, and proof it's you.
    if (!(await deviceCanAuthenticate())) { Alert.alert(r8('r8.al.title'), r8('r8.al.noLock')); return }
    if (!(await promptOnce('', true, r8('r8.al.prompt')))) return
    setMode(m)
  }

  return (
    <Screen>
      <Header title={r8('r8.al.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Row style={{ alignItems: 'flex-start' }}>
          <Ionicons name="finger-print" size={28} color={t.colors.primary} />
          <Txt muted size="sm" style={{ flex: 1 }}>{r8('r8.al.hint')}</Txt>
        </Row>
        <Txt weight="700" muted size="sm">{r8('r8.al.when')}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {APP_LOCK_MODES.map((m, i) => (
            <View key={m}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => { void choose(m) }} accessibilityRole="radio" accessibilityState={{ checked: mode === m }} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row>
                  <Txt weight="600" style={{ flex: 1 }}>{r8(LABEL[m])}</Txt>
                  <Ionicons name={mode === m ? 'radio-button-on' : 'radio-button-off'} size={22} color={mode === m ? t.colors.primary : t.colors.textFaint} />
                </Row>
              </Pressable>
            </View>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  )
}
