import { FlatList, RefreshControl, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader, Empty } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { sipAdminApi } from '../../../modules/sipAdmin'
import { StaffGate, when } from '../../../features/admin/AdminUi'
import { errorMessage } from '../../../shared/errors'

/** Super Admin → Security audit log: every security action and every look at personal data, newest first. */
export default function SecurityAudit() {
  return <StaffGate title="Security audit log">{(role) => role === 'SUPER_ADMIN' ? <Log /> : <NotSuper />}</StaffGate>
}

function NotSuper() {
  const router = useRouter()
  return (
    <Screen><Header title="Security audit log" onBack={() => router.back()} />
      <Empty icon="lock-closed-outline" title="Super Admin only" message="Only a Super Admin can read the security audit log." />
    </Screen>
  )
}

function Log() {
  const t = useTheme()
  const router = useRouter()
  const q = useQuery({ queryKey: ['sipAdmin', 'audit'], queryFn: () => sipAdminApi.audit(300) })
  return (
    <Screen>
      <Header title="Security audit log" subtitle={q.data ? `${q.data.length} entries` : undefined} onBack={() => router.back()} />
      <FlatList
        data={q.data ?? []}
        keyExtractor={(r, i) => `${String(r.at)}-${i}`}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
        contentContainerStyle={{ padding: t.spacing.lg, gap: 8, flexGrow: 1 }}
        ListEmptyComponent={q.isLoading ? <Loader /> : q.isError
          ? <Empty icon="cloud-offline-outline" title="Couldn't load" message={errorMessage(q.error)} actionTitle="Try again" onAction={() => void q.refetch()} />
          : <Empty icon="document-text-outline" title="No entries yet" />}
        renderItem={({ item: r }) => (
          <View style={{ borderRadius: 12, padding: 10, gap: 2, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Txt size="sm" weight="700" style={{ flex: 1 }}>{String(r.action ?? '').replace(/^SIP_/, '').replace(/_/g, ' ').toLowerCase()}</Txt>
              <Txt size="xs" muted>{when(r.at)}</Txt>
            </View>
            <Txt size="xs" muted>{[String(r.outcome ?? ''), r.targetType ? `${String(r.targetType)} ${String(r.targetId ?? '').slice(0, 16)}` : '', r.actorUserId ? `by ${String(r.actorUserId).slice(0, 8)}…` : ''].filter(Boolean).join(' · ')}</Txt>
            {!!r.metadata && <Txt size="xs" selectable>{String(r.metadata)}</Txt>}
          </View>
        )}
      />
    </Screen>
  )
}
