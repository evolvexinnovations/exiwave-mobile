import { useState } from 'react'
import { Alert, Platform, Pressable, RefreshControl, ScrollView, Switch, ToastAndroid, View } from 'react-native'
import { useRouter } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Loader, Empty, Divider } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useS4T, s4Has, type S4Key } from '../../core/i18n/extra/sip1204'
import { sipApi, type SecurityAlert } from '../../features/security/sipClient'
import { shortDate, clockTime } from '../../shared/time'
import { errorMessage } from '../../shared/errors'
import { useGuardT } from '../../core/i18n/extra/guard1204'
import { useStaffRole } from '../../features/admin/AdminUi'

const CLASS_COLOR: Record<string, string> = { TRUSTED: '#16A34A', VERIFIED: '#2563EB', UNVERIFIED: '#64748B', UNDER_REVIEW: '#D97706', SUSPICIOUS: '#DC2626', RESTRICTED: '#DC2626' }

/**
 * Settings → Account → Security centre (EXI-SIP, 4 Dec): your Trust ID and why your account has its status,
 * your devices' trust, security alerts, and the two choices that change what ExiWave does.
 */
export default function SecurityCenter() {
  const t = useTheme()
  const tr = useT()
  const s4 = useS4T()
  const router = useRouter()
  const qc = useQueryClient()
  const g = useGuardT()
  const staff = useStaffRole()
  const me = useQuery({ queryKey: ['sip', 'me'], queryFn: sipApi.me })
  const alerts = useQuery({ queryKey: ['sip', 'alerts'], queryFn: sipApi.alerts })
  const consents = useQuery({ queryKey: ['sip', 'consents'], queryFn: sipApi.consents })
  const [saving, setSaving] = useState<string | null>(null)
  const label = (k: string) => (s4Has(k) ? s4(k as S4Key) : k.split('.').pop() ?? k)

  const refresh = () => { void me.refetch(); void alerts.refetch(); void consents.refetch() }
  async function copyId(id: string) {
    await Clipboard.setStringAsync(id)
    if (Platform.OS === 'android') ToastAndroid.show(s4('s4.sc.copied'), ToastAndroid.SHORT)
    else Alert.alert(s4('s4.sc.copied'))
  }
  async function setConsent(purpose: string, granted: boolean) {
    setSaving(purpose)
    try { qc.setQueryData(['sip', 'consents'], await sipApi.setConsent(purpose, granted)) }
    catch (e) { Alert.alert(tr('chat.failed'), errorMessage(e, tr('common.tryAgainLater'))) }
    finally { setSaving(null) }
  }
  async function markSeen(a: SecurityAlert) {
    if (a.seenAt) return
    await sipApi.seen(a.id).catch(() => {})
    void alerts.refetch()
  }

  if (me.isLoading) return <Screen><Header title={s4('s4.sc.title')} onBack={() => router.back()} /><Loader /></Screen>
  if (me.isError || !me.data) {
    return (
      <Screen>
        <Header title={s4('s4.sc.title')} onBack={() => router.back()} />
        <Empty icon="cloud-offline-outline" title={s4('s4.sc.failed')} actionTitle={tr('common.retry')} onAction={refresh} />
      </Screen>
    )
  }
  const v = me.data
  const color = CLASS_COLOR[v.classification] ?? t.colors.primary
  return (
    <Screen>
      <Header title={s4('s4.sc.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={me.isRefetching} onRefresh={refresh} />}>
        <Card>
          <Txt size="sm" muted>{s4('s4.sc.trustId')}</Txt>
          <Row style={{ alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
            <Txt size="lg" weight="800" selectable style={{ letterSpacing: 1, fontVariant: ['tabular-nums'] }}>{v.trustId}</Txt>
            <Pressable onPress={() => { void copyId(v.trustId) }} accessibilityRole="button" accessibilityLabel={s4('s4.sc.copy')} hitSlop={10}
              style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
              <Ionicons name="copy-outline" size={18} color={t.colors.primary} />
              <Txt weight="700" color={t.colors.primary}>{s4('s4.sc.copy')}</Txt>
            </Pressable>
          </Row>
          <Txt size="xs" muted style={{ marginTop: 6 }}>{s4('s4.sc.trustHint')}</Txt>
        </Card>

        <Card>
          <Txt size="sm" muted>{s4('s4.sc.status')}</Txt>
          <Row gap={8} style={{ alignItems: 'center', marginTop: 6 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
            <Txt size="lg" weight="800" color={color}>{label(`s4.cls.${v.classification}`)}</Txt>
          </Row>
          {v.reasons.length > 0 && <Txt size="sm" weight="700" style={{ marginTop: 10 }}>{s4('s4.sc.why')}</Txt>}
          {v.reasons.map((r) => <Txt key={r.code} size="sm" color={t.colors.textMuted} style={{ marginTop: 2 }}>• {r.text}</Txt>)}
          {v.reviewedByPerson && <Txt size="xs" muted style={{ marginTop: 6 }}>{s4('s4.sc.reviewed')}</Txt>}
          {v.verifications.filter((x) => x.status === 'VERIFIED').length > 0 && (
            <Txt size="sm" color={t.colors.textMuted} style={{ marginTop: 8 }}>
              {s4('s4.sc.verifications')}: {v.verifications.filter((x) => x.status === 'VERIFIED').map((x) => label(`s4.method.${x.method}`)).join(', ')}
            </Txt>
          )}
        </Card>

        {v.devices.length > 0 && (
          <Card>
            <Txt weight="700">{s4('s4.sc.devices')}</Txt>
            {v.devices.map((d, i) => (
              <View key={d.deviceId}>
                {i > 0 && <Divider />}
                <Row style={{ alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Txt>{d.name || d.platform}</Txt>
                    {d.reasons.map((r) => <Txt key={r.code} size="xs" muted>{r.text}</Txt>)}
                  </View>
                  <Txt size="sm" weight="700" color={d.level === 'RISKY' ? t.colors.danger : d.level === 'TRUSTED' ? '#16A34A' : t.colors.textMuted}>{label(`s4.dev.${d.level}`)}</Txt>
                </Row>
              </View>
            ))}
          </Card>
        )}

        <Card>
          <Txt weight="700">{s4('s4.sc.alerts')}</Txt>
          {(alerts.data ?? []).length === 0 ? <Txt size="sm" muted style={{ marginTop: 6 }}>{s4('s4.sc.noAlerts')}</Txt> : (alerts.data ?? []).map((a, i) => (
            <Pressable key={a.id} onPress={() => { void markSeen(a) }} accessibilityRole="button">
              {i > 0 && <Divider />}
              <Row gap={10} style={{ paddingVertical: 8, alignItems: 'flex-start' }}>
                <Ionicons name={a.seenAt ? 'notifications-outline' : 'notifications'} size={18} color={a.level === 'HIGH' || a.level === 'CRITICAL' ? t.colors.danger : '#D97706'} />
                <View style={{ flex: 1 }}>
                  <Txt size="sm" weight={a.seenAt ? '400' : '700'}>{a.message}</Txt>
                  <Txt size="xs" muted>{shortDate(a.createdAt)} {clockTime(a.createdAt)}</Txt>
                </View>
              </Row>
            </Pressable>
          ))}
          {(alerts.data ?? []).some((a) => !a.seenAt) && (
            <Pressable onPress={() => router.push('/settings/linked-devices' as never)} accessibilityRole="button" style={{ marginTop: 6 }}>
              <Txt weight="700" color={t.colors.primary}>{label('s4.sc.devices')} →</Txt>
            </Pressable>
          )}
        </Card>

        <Card>
          <Txt weight="700">{s4('s4.sc.choices')}</Txt>
          {(['SECURITY_ALERTS', 'REPORT_CONTENT_REVIEW'] as const).map((p, i) => (
            <View key={p}>
              {i > 0 && <Divider />}
              <Row style={{ alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Txt>{s4(`s4.sc.${p}` as S4Key)}</Txt>
                  {p === 'REPORT_CONTENT_REVIEW' && <Txt size="xs" muted>{s4('s4.sc.REPORT_CONTENT_REVIEW.hint')}</Txt>}
                </View>
                <Switch value={!!consents.data?.[p]} accessibilityLabel={s4(`s4.sc.${p}` as S4Key)} disabled={!consents.data || saving === p}
                  onValueChange={(on) => { void setConsent(p, on) }} />
              </Row>
            </View>
          ))}
        </Card>
        {/* 5 Dec (owner): "More protection" removed. Staff keep their one link to the security admin screens. */}
        {!!staff.data && (
          <Card>
            <Pressable onPress={() => router.push('/admin/security' as never)} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }, pressed && { opacity: 0.6 }]}>
              <Ionicons name="speedometer-outline" size={20} color={t.colors.primary} />
              <Txt style={{ flex: 1 }}>{g('sc.admin')}</Txt>
              <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
            </Pressable>
          </Card>
        )}
      </ScrollView>
    </Screen>
  )
}
