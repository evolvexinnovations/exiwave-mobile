import { useState } from 'react'
import { FlatList, Pressable, RefreshControl, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader, Empty } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { sipAdminApi } from '../../../modules/sipAdmin'
import { StaffGate, ChipRow, RiskPill, when } from '../../../features/admin/AdminUi'
import { errorMessage } from '../../../shared/errors'

const STATES = ['OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED', 'ALL'] as const

/** Super Admin → Incidents: most severe first. Tap one to investigate, resolve or dismiss it. */
export default function Incidents() {
  return <StaffGate title="Incidents">{() => <List />}</StaffGate>
}

function List() {
  const t = useTheme()
  const router = useRouter()
  const [state, setState] = useState<(typeof STATES)[number]>('OPEN')
  const q = useQuery({ queryKey: ['sipAdmin', 'incidents', state], queryFn: () => sipAdminApi.incidents(state === 'ALL' ? undefined : state, 200), refetchInterval: 30_000 })
  return (
    <Screen>
      <Header title="Incidents" subtitle={q.data ? `${q.data.length} shown` : undefined} onBack={() => router.back()} />
      <FlatList
        data={q.data ?? []}
        keyExtractor={(r) => String(r.id)}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
        contentContainerStyle={{ padding: t.spacing.lg, gap: 10, flexGrow: 1 }}
        ListHeaderComponent={<View style={{ marginBottom: 6 }}><ChipRow options={STATES} value={state} onChange={setState} label={(s) => s.toLowerCase()} /></View>}
        ListEmptyComponent={q.isLoading ? <Loader /> : q.isError
          ? <Empty icon="cloud-offline-outline" title="Couldn't load" message={errorMessage(q.error)} actionTitle="Try again" onAction={() => void q.refetch()} />
          : <Empty icon="shield-checkmark-outline" title="No incidents" message="Nothing in this state." />}
        renderItem={({ item: i }) => (
          <Pressable onPress={() => router.push(`/admin/security/incident?id=${String(i.id)}` as never)} accessibilityRole="button"
            style={({ pressed }) => [{ borderRadius: 14, padding: 12, gap: 4, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.7 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <RiskPill risk={i.severity} />
              <Txt weight="700" style={{ flex: 1 }} numberOfLines={1}>{String(i.title ?? i.kind ?? '')}</Txt>
              <Txt size="xs" muted>{String(i.state ?? '').toLowerCase()}</Txt>
            </View>
            {!!i.summary && <Txt size="sm" numberOfLines={3}>{String(i.summary)}</Txt>}
            <Txt size="xs" muted>{[`${String(i.detections ?? 0)} detections`, i.trustId ? String(i.trustId) : '', i.assigneeId ? 'assigned' : 'unassigned', when(i.createdAt)].filter(Boolean).join(' · ')}</Txt>
          </Pressable>
        )}
      />
    </Screen>
  )
}
