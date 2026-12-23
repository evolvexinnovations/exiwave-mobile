import { useState } from 'react'
import { FlatList, RefreshControl, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Screen, Header, Loader, Empty } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { sipAdminApi } from '../../../modules/sipAdmin'
import { StaffGate, ChipRow } from '../../../features/admin/AdminUi'
import { DetectionCard } from '../../../features/admin/DetectionCard'
import { errorMessage } from '../../../shared/errors'

const RISKS = ['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const
const KINDS = ['ALL', 'SPAM', 'SCAM', 'PHISHING', 'IMPERSONATION', 'FRAUD', 'BULK_FORWARDING', 'SUSPICIOUS_URL', 'LOGIN_ANOMALY', 'ACCOUNT_TAKEOVER'] as const
const PERIODS = ['1', '7', '30', '90'] as const

/** Super Admin → Detections: every finding with its explanation (rule codes + plain sentence), filterable by risk and kind. */
export default function Detections() {
  return <StaffGate title="Detections">{() => <List />}</StaffGate>
}

function List() {
  const t = useTheme()
  const router = useRouter()
  const p = useLocalSearchParams<{ risk?: string; kind?: string; days?: string }>()
  const [risk, setRisk] = useState<(typeof RISKS)[number]>((RISKS as readonly string[]).includes(p.risk ?? '') ? p.risk as (typeof RISKS)[number] : 'ALL')
  const [kind, setKind] = useState<(typeof KINDS)[number]>((KINDS as readonly string[]).includes(p.kind ?? '') ? p.kind as (typeof KINDS)[number] : 'ALL')
  const [days, setDays] = useState<(typeof PERIODS)[number]>((PERIODS as readonly string[]).includes(p.days ?? '') ? p.days as (typeof PERIODS)[number] : '7')
  const q = useQuery({
    queryKey: ['sipAdmin', 'detections', risk, kind, days],
    queryFn: () => sipAdminApi.detections({ days: Number(days), risk: risk === 'ALL' ? undefined : risk, kind: kind === 'ALL' ? undefined : kind }, 200),
    refetchInterval: 30_000,
  })
  return (
    <Screen>
      <Header title="Detections" subtitle={q.data ? `${q.data.length} shown` : undefined} onBack={() => router.back()} />
      <FlatList
        data={q.data ?? []}
        keyExtractor={(r) => String(r.id)}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
        contentContainerStyle={{ padding: t.spacing.lg, gap: 10, flexGrow: 1 }}
        ListHeaderComponent={
          <View style={{ gap: 8, marginBottom: 6 }}>
            <ChipRow options={PERIODS} value={days} onChange={setDays} label={(d) => (d === '1' ? '24 h' : `${d} d`)} />
            <ChipRow options={RISKS} value={risk} onChange={setRisk} />
            <ChipRow options={KINDS} value={kind} onChange={setKind} label={(k) => k.replace(/_/g, ' ').toLowerCase()} />
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Loader /> : q.isError
          ? <Empty icon="cloud-offline-outline" title="Couldn't load" message={errorMessage(q.error)} actionTitle="Try again" onAction={() => void q.refetch()} />
          : <Empty icon="checkmark-done-outline" title="Nothing found" message="No detections match these filters." />}
        renderItem={({ item }) => <DetectionCard d={item} onIncident={(id) => router.push(`/admin/security/incident?id=${id}` as never)} />}
      />
    </Screen>
  )
}
