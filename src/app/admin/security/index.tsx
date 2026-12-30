import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Header, Txt, Loader, Empty } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { sipAdminApi } from '../../../modules/sipAdmin'
import { StaffGate, ChipRow, Section, RiskPill, RISK_COLOR, when } from '../../../features/admin/AdminUi'
import { kpis, dayBars, type Kpi } from '../../../features/admin/sipAdminModel'
import { errorMessage } from '../../../shared/errors'

const PERIODS = ['1', '7', '30', '90'] as const

/**
 * Super Admin → Security dashboard (EXI-SIP, 4 Dec pm). Refreshes every 30 s while open. Counts only: no message
 * content exists on the server, and fingerprints show how far a message travelled, never what it says.
 */
export default function SecurityDashboard() {
  return <StaffGate title="Security dashboard">{(role) => <Dash superAdmin={role === 'SUPER_ADMIN'} />}</StaffGate>
}

function Dash({ superAdmin }: { superAdmin: boolean }) {
  const t = useTheme()
  const router = useRouter()
  const [days, setDays] = useState<(typeof PERIODS)[number]>('7')
  const q = useQuery({ queryKey: ['sipAdmin', 'dashboard', days], queryFn: () => sipAdminApi.dashboard({ days: Number(days) }), refetchInterval: 30_000 })
  const go = (path: string) => router.push(path as never)
  const nav: { icon: keyof typeof Ionicons.glyphMap; label: string; path: string; only?: boolean }[] = [
    { icon: 'pulse-outline', label: 'Detections', path: '/admin/security/detections' },
    { icon: 'alert-circle-outline', label: 'Incidents', path: '/admin/security/incidents' },
    { icon: 'flag-outline', label: 'User reports', path: '/admin/security/reports' },
    { icon: 'person-circle-outline', label: 'Trust ID lookup', path: '/admin/security/trust' },
    { icon: 'link-outline', label: 'Link list (URL reputation)', path: '/admin/security/urls' },
    { icon: 'options-outline', label: 'Security configuration', path: '/admin/security/config' },
    { icon: 'document-text-outline', label: 'Security audit log', path: '/admin/security/audit', only: true },
  ]
  return (
    <Screen>
      <Header title="Security dashboard" subtitle={superAdmin ? 'Super Admin' : 'Platform admin'} onBack={() => (router.canGoBack() ? router.back() : router.replace('/settings' as never))} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 14, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        <ChipRow options={PERIODS} value={days} onChange={setDays} label={(d) => (d === '1' ? '24 h' : `${d} days`)} />
        {q.isLoading ? <Loader /> : q.isError || !q.data ? (
          <Empty icon="cloud-offline-outline" title="Couldn't load the dashboard" message={errorMessage(q.error)} actionTitle="Try again" onAction={() => void q.refetch()} />
        ) : (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {kpis(q.data).map((k) => <KpiTile key={k.key} k={k} />)}
            </View>
            <Section title="Detections per day">
              <DayChart data={q.data.byDay} />
            </Section>
            <Section title="By risk">
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((r) => {
                  const n = q.data.byRisk.find((x) => x.risk === r)?.count ?? 0
                  return (
                    <Pressable key={r} onPress={() => go(`/admin/security/detections?risk=${r}&days=${days}`)} accessibilityRole="button"
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 }}>
                      <RiskPill risk={r} /><Txt weight="700">{n}</Txt>
                    </Pressable>
                  )
                })}
              </View>
            </Section>
            {q.data.byKind.length > 0 && (
              <Section title="By kind">
                {q.data.byKind.map((k) => (
                  <Pressable key={k.kind} onPress={() => go(`/admin/security/detections?kind=${k.kind}&days=${days}`)} accessibilityRole="button"
                    style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                    <Txt size="sm">{k.kind.replace(/_/g, ' ').toLowerCase()}</Txt><Txt size="sm" weight="700">{k.count}</Txt>
                  </Pressable>
                ))}
              </Section>
            )}
            {q.data.byCountry.length > 0 && (
              <Section title="By country">
                {q.data.byCountry.slice(0, 8).map((c) => (
                  <View key={c.country} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 }}>
                    <Txt size="sm">{c.country}</Txt><Txt size="sm" weight="700">{c.count}</Txt>
                  </View>
                ))}
              </Section>
            )}
            <Section title="Most-forwarded messages">
              <Txt size="xs" muted>Opaque fingerprints only — ExiWave never sees what these messages say.</Txt>
              {q.data.topFingerprints.length === 0 ? <Txt size="sm" muted>None in this period.</Txt> : q.data.topFingerprints.map((f) => (
                <View key={f.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }}>
                  <Txt size="sm" style={{ fontFamily: 'monospace', flex: 1 }}>{f.fpShort}…</Txt>
                  <Txt size="xs" muted>{f.forwards} fwd · {f.forwarders} people · {f.reports} rep{f.linkFlagged ? ' · link' : ''}</Txt>
                  <RiskPill risk={f.risk} />
                </View>
              ))}
            </Section>
            <Section title="Protection status">
              {Object.entries(q.data.mode).map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 }}>
                  <Txt size="sm">{k.replace(/_/g, ' ')}</Txt>
                  <Txt size="sm" weight="700" color={v === 'OFF' ? t.colors.danger : v === 'OBSERVE' ? '#D97706' : '#16A34A'}>{v}</Txt>
                </View>
              ))}
            </Section>
            <Txt size="xs" muted>Since {when(q.data.since)} · refreshes every 30 s</Txt>
          </>
        )}
        <Section title="Tools">
          {nav.filter((n) => !n.only || superAdmin).map((n) => (
            <Pressable key={n.path} onPress={() => go(n.path)} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
              <Ionicons name={n.icon} size={20} color={t.colors.primary} />
              <Txt style={{ flex: 1 }}>{n.label}</Txt>
              <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
            </Pressable>
          ))}
        </Section>
      </ScrollView>
    </Screen>
  )
}

function KpiTile({ k }: { k: Kpi }) {
  const t = useTheme()
  const c = k.tone === 'bad' ? RISK_COLOR.HIGH : k.tone === 'warn' ? RISK_COLOR.MEDIUM : k.tone === 'good' ? '#16A34A' : t.colors.text
  return (
    <View accessibilityLabel={`${k.label}: ${k.value}`} style={{ width: '48%', flexGrow: 1, borderRadius: 14, padding: 12, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border }}>
      <Txt size="xs" muted numberOfLines={1}>{k.label}</Txt>
      <Txt size="xl" weight="800" color={c} style={{ fontVariant: ['tabular-nums'] }}>{k.value.toLocaleString('en-IN')}</Txt>
      {!!k.hint && <Txt size="xs" faint numberOfLines={1}>{k.hint}</Txt>}
    </View>
  )
}

function DayChart({ data }: { data: { day: string; count: number }[] }) {
  const t = useTheme()
  const bars = dayBars(data)
  if (!bars.length) return <Txt size="sm" muted>No detections in this period.</Txt>
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 90 }}>
        {bars.map((b) => (
          <View key={b.day} accessibilityLabel={`${b.day}: ${b.count}`} style={{ flex: 1, height: Math.max(2, b.share * 88), backgroundColor: t.colors.primary, borderTopLeftRadius: 3, borderTopRightRadius: 3, opacity: 0.85 }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        <Txt size="xs" muted>{bars[0].day.slice(5)}</Txt>
        <Txt size="xs" muted>max {Math.max(...bars.map((b) => b.count))}</Txt>
        <Txt size="xs" muted>{bars[bars.length - 1].day.slice(5)}</Txt>
      </View>
    </View>
  )
}
