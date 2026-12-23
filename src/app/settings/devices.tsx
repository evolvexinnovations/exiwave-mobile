import { View, ScrollView, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Button, Loader, Empty } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { devicesApi, sessionsApi } from '../../modules/devices'
import { useDeviceLabels } from '../../features/settings/useDeviceLabels'
import { useT } from '../../core/i18n'
import { useFxhT } from '../../core/i18n/extra/fixesHome'
import { errorMessage } from '../../shared/errors'

export default function Devices() {
  const t = useTheme()
  const tr = useT()
  const fx = useFxhT()
  const failed = (e: unknown) => Alert.alert(fx('fxh.actionFailed'), errorMessage(e))
  const router = useRouter()
  const qc = useQueryClient()
  const dl = useDeviceLabels()
  const devices = useQuery({ queryKey: ['devices'], queryFn: devicesApi.list })
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: async () => (await sessionsApi.list()).sessions })
  const invalidate = () => { qc.invalidateQueries({ queryKey: ['devices'] }); qc.invalidateQueries({ queryKey: ['sessions'] }) }

  function revoke(id: string, name: string) {
    Alert.alert(tr('devices.signOutQ'), `${name} ${tr('devices.signOutBody')}`, [{ text: tr('common.cancel'), style: 'cancel' }, { text: tr('more.signOut'), style: 'destructive', onPress: async () => { try { await devicesApi.revoke(id) } catch (e) { failed(e) } finally { invalidate() } } }])
  }

  if (devices.isLoading) return <Screen><Header title={tr('devices.title')} onBack={() => router.back()} /><Loader /></Screen>
  if (devices.isError && !devices.data) {
    return (
      <Screen>
        <Header title={tr('devices.title')} onBack={() => router.back()} />
        <Empty icon="cloud-offline-outline" title={fx('fxh.loadFailed')} message={errorMessage(devices.error, fx('fxh.loadFailedHint'))} actionTitle={fx('fxh.retry')} onAction={() => void devices.refetch()} />
      </Screen>
    )
  }

  return (
    <Screen>
      <Header title={tr('devices.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Txt weight="700" muted size="sm">{tr('devices.header')}</Txt>
        {(devices.data ?? []).map((d) => (
          <Card key={d.id}>
            <Row>
              <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: d.current ? FEATURE.chats : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={d.platform === 'IOS' ? 'logo-apple' : d.platform === 'ANDROID' ? 'logo-android' : dl.iconOf(d)} size={22} color={d.current ? '#fff' : t.colors.textMuted} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt weight="700" numberOfLines={2}>{dl.nameOf(d)}{d.current ? `  · ${tr('devices.thisDevice')}` : ''}</Txt>
                {!!(d.model || d.osVersion) && <Txt size="xs" muted numberOfLines={1}>{[d.manufacturer && d.model && !d.model.toLowerCase().startsWith(d.manufacturer.toLowerCase()) ? `${d.manufacturer} ${d.model}` : d.model, d.osVersion].filter(Boolean).join(' · ')}</Txt>}
                <Txt size="sm" muted>{d.current ? dl.rs('rset.dev.activeNow') : dl.activeOf(d.lastSeenAt || d.createdAt)}{d.pushEnabled ? ` · ${tr('devices.pushOn')}` : ''}</Txt>
              </View>
              {!d.current && <Button title={tr('more.signOut')} variant="secondary" style={{ height: 34, paddingHorizontal: 12 }} onPress={() => revoke(d.id, dl.nameOf(d))} />}
            </Row>
          </Card>
        ))}
        {(sessions.data?.length ?? 0) > 1 && (
          <Button title={tr('devices.signOutAll')} variant="secondary" onPress={async () => { try { await sessionsApi.revokeOthers() } catch (e) { failed(e) } finally { invalidate() } }} />
        )}
        <Txt faint size="xs" style={{ textAlign: 'center' }}>{tr('devices.footer')}</Txt>
      </ScrollView>
    </Screen>
  )
}
