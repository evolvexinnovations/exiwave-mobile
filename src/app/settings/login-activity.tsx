import { FlatList, Linking, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Loader, Empty, Divider } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { securityApi, type LoginEvent } from '../../modules/security'
import { useSecT, type SecKey } from '../../core/i18n/extra/security1203'
import { placeLine } from '../../features/devices/loginLocationModel'
import { shortDate, clockTime } from '../../shared/time'
import { useT } from '../../core/i18n'

/** Settings → Account → Login activity (3 Dec): every sign-in — when, how, network place / IP, GPS if allowed. */
export default function LoginActivity() {
  const t = useTheme()
  const s = useSecT()
  const tr = useT()
  const router = useRouter()
  const q = useQuery({ queryKey: ['me', 'logins'], queryFn: securityApi.logins })
  return (
    <Screen>
      <Header title={s('sec.logins.title')} onBack={() => router.back()} />
      {q.isLoading ? <Loader /> : q.isError ? <Empty icon="cloud-offline-outline" title={s('sec.failed')} actionTitle={tr('common.retry')} onAction={() => { void q.refetch() }} /> : (
        <FlatList
          data={q.data ?? []}
          keyExtractor={(e) => e.id}
          contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}
          ListHeaderComponent={<Txt size="sm" muted>{s('sec.logins.hint')}</Txt>}
          ListEmptyComponent={<Empty icon="log-in-outline" title={s('sec.logins.none')} />}
          renderItem={({ item }) => <LoginRow e={item} />}
        />
      )}
    </Screen>
  )
}

function LoginRow({ e }: { e: LoginEvent }) {
  const t = useTheme()
  const s = useSecT()
  const place = placeLine(e)
  const gps = e.latitude != null && e.longitude != null ? `${e.latitude.toFixed(4)}, ${e.longitude.toFixed(4)}` : null
  return (
    <Card>
      <Row gap={10}>
        <Ionicons name="log-in-outline" size={20} color={t.colors.primary} />
        <Txt weight="700" style={{ flex: 1 }}>{methodLabel(s, e.method)}</Txt>
        <Txt size="sm" muted>{shortDate(e.createdAt)} · {clockTime(e.createdAt)}</Txt>
      </Row>
      {!!place && <><Divider /><Txt size="sm" muted>{s('sec.logins.network')}: {place}</Txt></>}
      {!!gps && (
        <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(`geo:${e.latitude},${e.longitude}?q=${e.latitude},${e.longitude}`).catch(() => {}) }}
          style={({ pressed }) => [{ paddingTop: 4 }, pressed && { opacity: 0.6 }]}>
          <Txt size="sm" color={t.colors.primary}>{s('sec.logins.gps')}: {gps}{e.accuracyM != null ? ` (±${Math.round(e.accuracyM)} m)` : ''}</Txt>
        </Pressable>
      )}
      {!!e.userAgent && <Txt size="xs" faint numberOfLines={1}>{e.userAgent}</Txt>}
    </Card>
  )
}

const METHODS = ['OTP', 'FIREBASE', 'PASSWORD', 'TWO_STEP', 'PASSKEY', 'LINKED', 'REGISTER', 'OTHER'] as const
function methodLabel(s: (k: SecKey) => string, m: string): string {
  return s((`sec.m.${(METHODS as readonly string[]).includes(m) ? m : 'OTHER'}`) as SecKey)
}
