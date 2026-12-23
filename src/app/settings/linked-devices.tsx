import { useCallback } from 'react'
import { View, ScrollView, Pressable, Alert, RefreshControl, ActivityIndicator } from 'react-native'
import { useRouter, useFocusEffect } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Row, Header, Card, Divider } from '../../ui/components'
import { useTheme, BRAND, FEATURE } from '../../ui/theme'
import { devicesApi } from '../../modules/devices'
import { useDeviceLabels } from '../../features/settings/useDeviceLabels'
import type { DeviceView } from '../../modules/types'
import { useT } from '../../core/i18n'
import { useFxhT } from '../../core/i18n/extra/fixesHome'
import { errorMessage } from '../../shared/errors'

export default function LinkedDevices() {
  const t = useTheme()
  const tr = useT()
  const fx = useFxhT()
  const router = useRouter()
  const qc = useQueryClient()
  const dl = useDeviceLabels()
  const devices = useQuery({ queryKey: ['devices'], queryFn: devicesApi.list, refetchInterval: 15_000 })
  // Coming back from "Link a device" (or the app) must show the new device: refetch whenever this screen is focused.
  useFocusEffect(useCallback(() => { void devices.refetch() }, [devices.refetch])) // eslint-disable-line react-hooks/exhaustive-deps

  function revoke(d: DeviceView) {
    Alert.alert(tr('linked.logOutQ').replace('{name}', dl.nameOf(d)), tr('linked.logOutBody'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('linked.logOut'), style: 'destructive', onPress: async () => {
        // Removed from the list at once; on failure it comes back and the reason is shown.
        const before = qc.getQueryData<DeviceView[]>(['devices'])
        if (before) qc.setQueryData(['devices'], before.filter((x) => x.id !== d.id))
        try { await devicesApi.revoke(d.id) }
        catch (e) { if (before) qc.setQueryData(['devices'], before); Alert.alert(fx('fxh.actionFailed'), errorMessage(e)) }
        finally { void qc.invalidateQueries({ queryKey: ['devices'] }) }
      } }
    ])
  }

  const list = devices.data ?? []
  const companions = list.filter((d) => !d.current)

  return (
    <Screen>
      <Header title={tr('menu.linkedDevices')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}
        refreshControl={<RefreshControl refreshing={devices.isRefetching} onRefresh={() => void devices.refetch()} tintColor={t.colors.primary} />}>
        <Pressable onPress={() => router.push('/link-scan')}>
          <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 18, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="qr-code" size={24} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Txt weight="800" color="#fff" size="lg">{tr('linked.linkDevice')}</Txt>
              <Txt color="rgba(255,255,255,0.9)" size="sm">{tr('linked.linkHint')}</Txt>
            </View>
          </LinearGradient>
        </Pressable>

        {devices.isLoading ? (
          <ActivityIndicator color={t.colors.primary} style={{ marginTop: t.spacing.lg }} />
        ) : devices.isError && !devices.data ? (
          // Never show "no linked devices" when the list simply failed to load.
          <Pressable onPress={() => void devices.refetch()} style={{ marginTop: t.spacing.sm, padding: t.spacing.md, borderRadius: 14, backgroundColor: t.colors.surfaceAlt }}>
            <Txt weight="700">{tr('common.tryAgainLater')}</Txt>
            <Txt size="sm" muted>{tr('common.retry')}</Txt>
          </Pressable>
        ) : (
          <Txt weight="700" size="sm" muted style={{ marginTop: t.spacing.sm }}>
            {companions.length > 0 ? tr('linked.header') : tr('linked.none')}
          </Txt>
        )}
        {companions.length > 0 && (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {companions.map((d, i) => (
              <View key={d.id}>
                {i > 0 && <Divider />}
                <Pressable onPress={() => revoke(d)} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <Row gap={12}>
                    <View style={{ width: 40, height: 40, borderRadius: 11, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name={dl.iconOf(d)} size={20} color={FEATURE.chats} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Txt weight="600" numberOfLines={1}>{dl.nameOf(d)}</Txt>
                      <Txt size="sm" muted numberOfLines={1}>{[dl.activeOf(d.lastSeenAt || d.createdAt), dl.rs('rset.dev.tapLogOut')].filter(Boolean).join(' · ')}</Txt>
                    </View>
                    <Ionicons name="log-out-outline" size={20} color={t.colors.danger} />
                  </Row>
                </Pressable>
              </View>
            ))}
          </Card>
        )}

        <Txt faint size="xs" style={{ textAlign: 'center', paddingHorizontal: 16, marginTop: 4 }}>
          {tr('linked.footer')}
        </Txt>
      </ScrollView>
    </Screen>
  )
}
