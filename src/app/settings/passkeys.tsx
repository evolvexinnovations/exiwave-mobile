import { useState } from 'react'
import { View, ScrollView, Alert, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Screen, Txt, Header, Card, Button, Row, Divider, Loader } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { passkeysApi } from '../../modules/round6'
import { createPasskey, passkeySupported } from '../../features/auth/passkeys'
import { errorMessage } from '../../shared/errors'
import { shortDate } from '../../shared/time'
import { useParT } from '../../core/i18n/extra/parity'
import { useT } from '../../core/i18n'

/** Settings → Passkeys: sign in without SMS codes, using this phone's screen lock. */
export default function Passkeys() {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  const router = useRouter()
  const q = useQuery({ queryKey: ['passkeys'], queryFn: passkeysApi.list })
  const [busy, setBusy] = useState(false)
  const supported = passkeySupported()
  async function create() {
    setBusy(true)
    try { await createPasskey(par('par.pk.thisPhone')); await q.refetch(); Alert.alert(par('par.pk.created')) }
    catch (e) { Alert.alert(par('par.pk.title'), errorMessage(e, par('par.pk.failed'))) } finally { setBusy(false) }
  }
  function remove(id: string) {
    Alert.alert(par('par.pk.removeQ'), undefined, [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: par('par.pk.remove'), style: 'destructive', onPress: async () => { try { await passkeysApi.remove(id); void q.refetch() } catch (e) { Alert.alert(errorMessage(e)) } } }
    ])
  }
  return (
    <Screen>
      <Header title={par('par.pk.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }}>
        <View style={{ alignItems: 'center', gap: 10 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="finger-print" size={36} color={t.colors.primary} /></View>
          <Txt muted size="sm" style={{ textAlign: 'center' }}>{par('par.pk.intro')}</Txt>
        </View>
        {q.isLoading ? <Loader /> : (q.data ?? []).length > 0 && (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {(q.data ?? []).map((p, i) => (
              <View key={p.id}>
                {i > 0 && <Divider />}
                <Row style={{ padding: t.spacing.md }}>
                  <Ionicons name="key-outline" size={20} color={t.colors.textMuted} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="700">{p.name || par('par.pk.thisPhone')}</Txt>
                    <Txt size="xs" muted>{par('par.pk.createdOn', { date: shortDate(p.createdAt) })}{p.lastUsedAt ? ` · ${par('par.pk.used', { date: shortDate(p.lastUsedAt) })}` : ''}</Txt>
                  </View>
                  <Pressable onPress={() => remove(p.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={par('par.pk.remove')}><Ionicons name="trash-outline" size={20} color={t.colors.danger} /></Pressable>
                </Row>
              </View>
            ))}
          </Card>
        )}
        {supported ? <Button title={par('par.pk.create')} icon="add" variant="gradient" loading={busy} onPress={create} />
          : <Txt size="sm" color={t.colors.danger}>{par('par.pk.unsupported')}</Txt>}
      </ScrollView>
    </Screen>
  )
}
