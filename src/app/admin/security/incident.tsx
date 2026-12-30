import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader, Empty, Button } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { sipAdminApi } from '../../../modules/sipAdmin'
import { StaffGate, RiskPill, ReasonSheet, Section, when, useStaffRole } from '../../../features/admin/AdminUi'
import { DetectionCard } from '../../../features/admin/DetectionCard'
import { errorMessage } from '../../../shared/errors'

type Act = { state?: string; assignToMe?: boolean; title: string; action: string; danger?: boolean }

/**
 * One incident: what happened (its detections, each with its explanation), who it concerns (Trust ID only —
 * looking the person up is a separate audited step), and the actions. Every change needs a reason and uses the
 * incident's version, so two reviewers can't overwrite each other.
 */
export default function IncidentScreen() {
  return <StaffGate title="Incident">{() => <Detail />}</StaffGate>
}

function Detail() {
  const t = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const { id } = useLocalSearchParams<{ id: string }>()
  const q = useQuery({ queryKey: ['sipAdmin', 'incident', id], queryFn: () => sipAdminApi.incident(id!), enabled: !!id })
  const role = useStaffRole()
  const [act, setAct] = useState<Act | null>(null)
  if (q.isLoading) return <Screen><Header title="Incident" onBack={() => router.back()} /><Loader /></Screen>
  if (q.isError || !q.data) return (
    <Screen><Header title="Incident" onBack={() => router.back()} />
      <Empty icon="cloud-offline-outline" title="Couldn't load" message={errorMessage(q.error)} actionTitle="Try again" onAction={() => void q.refetch()} />
    </Screen>
  )
  const i = q.data.incident
  const state = String(i.state ?? '')
  const open = state === 'OPEN' || state === 'INVESTIGATING'
  const run = async (reason: string) => {
    if (!act) return
    const next = await sipAdminApi.updateIncident(id!, { state: act.state, assignToMe: act.assignToMe, reason, resolution: act.state === 'RESOLVED' || act.state === 'DISMISSED' ? reason : undefined, version: Number(i.version) })
    qc.setQueryData(['sipAdmin', 'incident', id], next)
    void qc.invalidateQueries({ queryKey: ['sipAdmin', 'incidents'] })
    void qc.invalidateQueries({ queryKey: ['sipAdmin', 'dashboard'] })
  }
  return (
    <Screen>
      <Header title="Incident" subtitle={state.toLowerCase()} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 12, paddingBottom: 40 }}>
        <Section title={String(i.title ?? i.kind ?? 'Incident')} right={<RiskPill risk={i.severity} />}>
          {!!i.summary && <Txt size="sm">{String(i.summary)}</Txt>}
          <Txt size="xs" muted>{[String(i.kind ?? ''), `opened ${when(i.createdAt)}`, i.resolvedAt ? `closed ${when(i.resolvedAt)}` : '', i.assigneeId ? 'assigned' : 'unassigned'].filter(Boolean).join(' · ')}</Txt>
          {!!i.resolution && <Txt size="sm" muted>Resolution: {String(i.resolution)}</Txt>}
          {!!i.trustId && (
            <Button title={`Look up ${String(i.trustId)}`} variant="ghost" icon="person-circle-outline"
              onPress={() => router.push(`/admin/security/trust?q=${encodeURIComponent(String(i.trustId))}` as never)} />
          )}
          {!!i.classification && <Txt size="xs" muted>Account status: {String(i.classification)}</Txt>}
        </Section>
        <View style={{ gap: 8 }}>
          {open && state === 'OPEN' && <Button title="Investigate (assign to me)" variant="gradient" icon="search-outline" onPress={() => setAct({ state: 'INVESTIGATING', assignToMe: true, title: 'Investigate', action: 'Start investigating' })} />}
          {open && <Button title="Resolve" variant="secondary" icon="checkmark-circle-outline" onPress={() => setAct({ state: 'RESOLVED', title: 'Resolve incident', action: 'Resolve' })} />}
          {open && <Button title="Dismiss (no problem found)" variant="ghost" onPress={() => setAct({ state: 'DISMISSED', title: 'Dismiss incident', action: 'Dismiss' })} />}
          {!open && <Button title="Reopen" variant="secondary" icon="refresh-outline" onPress={() => setAct({ state: 'OPEN', title: 'Reopen incident', action: 'Reopen' })} />}
          {role.data !== 'SUPER_ADMIN' && <Txt size="xs" muted>Marking an account suspicious or restricted needs a Super Admin (Trust ID lookup).</Txt>}
        </View>
        <Txt weight="800">Detections ({q.data.detections.length})</Txt>
        {q.data.detections.map((d) => <DetectionCard key={String(d.id)} d={d} />)}
      </ScrollView>
      {act && <ReasonSheet title={act.title} body="Your reason is saved with the incident and in the audit log." action={act.action} danger={act.danger} onSubmit={run} onClose={() => setAct(null)} />}
    </Screen>
  )
}
