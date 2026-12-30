import { useState } from 'react'
import { FlatList, RefreshControl, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader, Empty, Button } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { sipAdminApi, type Row } from '../../../modules/sipAdmin'
import { StaffGate, ChipRow, ReasonSheet, when } from '../../../features/admin/AdminUi'
import { errorMessage } from '../../../shared/errors'

const STATES = ['OPEN', 'REVIEWED', 'ACTIONED', 'DISMISSED'] as const
type Pending = { r: Row; kind: 'evidence' } | { r: Row; kind: 'decide'; state: 'REVIEWED' | 'ACTIONED' | 'DISMISSED' | 'OPEN' }

/**
 * Super Admin → User reports (the moderation queue), oldest first. Messages are end-to-end encrypted, so a
 * reviewer sees what a report says only when the reporter chose to share the text — and opening it is a
 * separate step with a reason, recorded in the audit log.
 */
export default function Reports() {
  return <StaffGate title="User reports">{() => <Queue />}</StaffGate>
}

function Queue() {
  const t = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const [state, setState] = useState<(typeof STATES)[number]>('OPEN')
  const [pending, setPending] = useState<Pending | null>(null)
  const [shown, setShown] = useState<Record<string, string>>({})
  const q = useQuery({ queryKey: ['sipAdmin', 'reports', state], queryFn: () => sipAdminApi.reports(state, 200), refetchInterval: 30_000 })

  const submit = async (reason: string) => {
    if (!pending) return
    const id = String(pending.r.id)
    if (pending.kind === 'evidence') {
      const e = await sipAdminApi.evidence(id, reason)
      setShown((s) => ({ ...s, [id]: e.shared ? e.text : '(The reporter did not share the message.)' }))
      return
    }
    await sipAdminApi.decide(id, pending.state, reason)
    void qc.invalidateQueries({ queryKey: ['sipAdmin', 'reports'] })
    void qc.invalidateQueries({ queryKey: ['sipAdmin', 'dashboard'] })
  }

  return (
    <Screen>
      <Header title="User reports" subtitle={q.data ? `${q.data.length} ${state.toLowerCase()}` : undefined} onBack={() => router.back()} />
      <FlatList
        data={q.data ?? []}
        keyExtractor={(r) => String(r.id)}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
        contentContainerStyle={{ padding: t.spacing.lg, gap: 10, flexGrow: 1 }}
        ListHeaderComponent={<View style={{ marginBottom: 6 }}><ChipRow options={STATES} value={state} onChange={setState} label={(s) => s.toLowerCase()} /></View>}
        ListEmptyComponent={q.isLoading ? <Loader /> : q.isError
          ? <Empty icon="cloud-offline-outline" title="Couldn't load" message={errorMessage(q.error)} actionTitle="Try again" onAction={() => void q.refetch()} />
          : <Empty icon="checkmark-done-outline" title="Queue is empty" message="No reports in this state." />}
        renderItem={({ item: r }) => {
          const id = String(r.id)
          const target = r.channelId ? 'channel' : r.groupId ? 'group' : r.statusId ? 'status' : 'person'
          return (
            <View style={{ borderRadius: 14, padding: 12, gap: 6, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Txt weight="700" style={{ flex: 1 }}>{String(r.category ?? 'Report').replace(/_/g, ' ').toLowerCase()} · {target}</Txt>
                <Txt size="xs" muted>{when(r.createdAt)}</Txt>
              </View>
              {!!r.note && <Txt size="sm">“{String(r.note)}”</Txt>}
              <Txt size="xs" muted>
                {[r.reportedTrustId ? String(r.reportedTrustId) : '', r.reportedClassification ? String(r.reportedClassification).toLowerCase() : '',
                  `${String(r.reports30d ?? 0)} reports in 30 days`, r.isForward ? `forwarded message (${String(r.forwardCount ?? '?')} forwards)` : '',
                  r.hasEvidence ? 'message shared by reporter' : 'no message shared'].filter(Boolean).join(' · ')}
              </Txt>
              {!!r.decision && <Txt size="xs" muted>Decision: {String(r.decision)}</Txt>}
              {shown[id] !== undefined && (
                <View style={{ borderRadius: 10, padding: 10, backgroundColor: t.colors.surfaceAlt }}>
                  <Txt size="xs" muted>Shared by the reporter (viewing was logged):</Txt>
                  <Txt size="sm" selectable>{shown[id]}</Txt>
                </View>
              )}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                {!!r.hasEvidence && shown[id] === undefined && <Button title="View shared message" variant="ghost" icon="eye-outline" onPress={() => setPending({ r, kind: 'evidence' })} />}
                {!!r.reportedTrustId && <Button title="Trust ID" variant="ghost" icon="person-circle-outline" onPress={() => router.push(`/admin/security/trust?q=${encodeURIComponent(String(r.reportedTrustId))}` as never)} />}
              </View>
              {state === 'OPEN' ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button style={{ flex: 1 }} title="Action taken" variant="danger" onPress={() => setPending({ r, kind: 'decide', state: 'ACTIONED' })} />
                  <Button style={{ flex: 1 }} title="Reviewed" variant="secondary" onPress={() => setPending({ r, kind: 'decide', state: 'REVIEWED' })} />
                  <Button style={{ flex: 1 }} title="Dismiss" variant="ghost" onPress={() => setPending({ r, kind: 'decide', state: 'DISMISSED' })} />
                </View>
              ) : (
                <Button title="Reopen" variant="ghost" icon="refresh-outline" onPress={() => setPending({ r, kind: 'decide', state: 'OPEN' })} />
              )}
            </View>
          )
        }}
      />
      {pending && (
        <ReasonSheet
          title={pending.kind === 'evidence' ? 'View the shared message' : pending.state === 'OPEN' ? 'Reopen report' : `Mark ${pending.state.toLowerCase()}`}
          body={pending.kind === 'evidence' ? 'The reporter chose to share this message. Why are you opening it? This is recorded in the audit log.' : 'Your reason is saved with the decision and in the audit log.'}
          action={pending.kind === 'evidence' ? 'Open message' : 'Save decision'}
          danger={pending.kind === 'decide' && pending.state === 'ACTIONED'}
          onSubmit={submit} onClose={() => setPending(null)} />
      )}
    </Screen>
  )
}
