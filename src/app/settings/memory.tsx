import { useState } from 'react'
import { View, ScrollView, Switch, Alert, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Empty, IconButton } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { memoryApi } from '../../modules/memory'
import { assistantApi } from '../../modules/assistant'
import { useT } from '../../core/i18n'
import { useExiT } from '../../core/i18n/extra/exi'
import { SetupSheet } from '../../features/exi/SetupPanel'
import { useCapabilities, CAP_ORDER } from '../../features/exi/capabilities'
import { shortDate } from '../../shared/time'

/**
 * Settings → Exi & memory. The capability switches (voice, reminders, chat access, Hey Exi, …) live in
 * Exi's own setup panel so they are discoverable from the Exi tab; this screen links to it and keeps
 * the memory switch + remembered facts + important dates. No provider or model names anywhere.
 */
export default function Memory() {
  const t = useTheme()
  const tr = useT()
  const x = useExiT()
  const router = useRouter()
  const qc = useQueryClient()
  const [setupOpen, setSetupOpen] = useState(false)
  const { caps } = useCapabilities()
  const setting = useQuery({ queryKey: ['memory', 'setting'], queryFn: memoryApi.setting })
  const exi = useQuery({ queryKey: ['exi', 'status'], queryFn: assistantApi.status, retry: false })
  const entries = useQuery({ queryKey: ['memory', 'entries'], queryFn: async () => (await memoryApi.list(0, 100)).items, enabled: setting.data?.enabled })
  const dates = useQuery({ queryKey: ['exi', 'dates'], queryFn: assistantApi.dates.list, retry: false })
  const invalidate = () => { qc.invalidateQueries({ queryKey: ['memory'] }); qc.invalidateQueries({ queryKey: ['exi', 'capabilities'] }) }

  async function toggle(v: boolean) {
    if (!v) { Alert.alert(tr('memory.turnOffQ'), tr('memory.turnOffHint'), [{ text: tr('common.cancel'), style: 'cancel' }, { text: tr('memory.turnOffDelete'), style: 'destructive', onPress: async () => { await memoryApi.setEnabled(false); invalidate() } }]); return }
    await memoryApi.setEnabled(true); invalidate()
  }
  const enabledCount = CAP_ORDER.filter((id) => caps[id].enabled).length
  const recentError = !!exi.data?.lastErrorAt && (!exi.data.lastOkAt || exi.data.lastErrorAt > exi.data.lastOkAt)

  return (
    <Screen>
      <Header title={tr('more.memory')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Card onPress={() => setSetupOpen(true)}>
          <Row>
            <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: FEATURE.exi, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="sparkles" size={20} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Txt weight="700">{x('exi.whatCanDo')}</Txt>
              <Txt size="sm" muted>{x('exi.settings.setupHint').replace('{n}', String(enabledCount)).replace('{total}', String(CAP_ORDER.length))}</Txt>
            </View>
            <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
          </Row>
        </Card>
        <Card>
          <Row>
            <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: FEATURE.exi, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="bulb" size={20} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Txt weight="700">{tr('memory.personal')}</Txt>
              <Txt size="sm" muted>{tr('memory.personalHint')}</Txt>
            </View>
            <Switch accessibilityLabel={tr('memory.personal')} value={setting.data?.enabled ?? false} onValueChange={toggle} trackColor={{ true: FEATURE.exi }} />
          </Row>
        </Card>
        <Card onPress={() => router.push('/settings/dates')}>
          <Row>
            <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: FEATURE.share, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="gift" size={20} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Txt weight="700">{x('exi.dates.title')}</Txt>
              <Txt size="sm" muted>{dates.data ? x('exi.settings.datesCount').replace('{n}', String(dates.data.length)) : x('exi.dates.hint')}</Txt>
            </View>
            <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
          </Row>
        </Card>
        <Card style={{ gap: 6 }}>
          <Row gap={10}>
            <Ionicons name={exi.isError ? 'cloud-offline' : exi.data?.enabled ? (recentError ? 'warning' : 'checkmark-circle') : 'close-circle'} size={20}
              color={exi.isError ? t.colors.danger : exi.data?.enabled ? (recentError ? '#F59E0B' : '#22C55E') : t.colors.danger} />
            <Txt weight="700" style={{ flex: 1 }}>{x('exi.status.title')}</Txt>
            <Pressable onPress={() => exi.refetch()} hitSlop={8}><Ionicons name="refresh" size={18} color={t.colors.textMuted} /></Pressable>
          </Row>
          {exi.isError ? <Txt size="sm" color={t.colors.danger}>{x('exi.status.unreachable')}</Txt>
            : exi.isLoading ? <Txt size="sm" muted>…</Txt>
            : !exi.data?.enabled ? <Txt size="sm" color={t.colors.danger}>{x('exi.status.off')}</Txt>
            : <>
                <Txt size="sm" muted>{x('exi.status.on')}</Txt>
                {exi.data.lastOkAt && <Txt size="sm" muted>{x('exi.status.lastOk')}: {new Date(exi.data.lastOkAt).toLocaleString()}</Txt>}
                {recentError && <Txt size="xs" color="#F59E0B">{x('exi.status.recentError')}{exi.data.lastErrorAt ? ` (${shortDate(exi.data.lastErrorAt)})` : ''}</Txt>}
                {!exi.data.lastOkAt && !exi.data.lastErrorAt && <Txt size="sm" muted>{tr('exi.statusNoCalls')}</Txt>}
              </>}
        </Card>
        {setting.data?.enabled && (
          <>
            <Txt weight="700" muted size="sm">{tr('memory.remembered')}</Txt>
            {(entries.data ?? []).map((e) => (
              <Card key={e.id}>
                <Row>
                  <Txt style={{ flex: 1 }}>{e.content}</Txt>
                  <IconButton name="close-circle" color={t.colors.textFaint} onPress={async () => { await memoryApi.remove(e.id); invalidate() }} />
                </Row>
              </Card>
            ))}
            {(entries.data?.length ?? 0) === 0 && <View style={{ height: 200 }}><Empty icon="bulb-outline" title={tr('memory.empty.title')} message={tr('memory.empty.hint')} /></View>}
          </>
        )}
      </ScrollView>
      <SetupSheet visible={setupOpen} onClose={() => setSetupOpen(false)} />
    </Screen>
  )
}
