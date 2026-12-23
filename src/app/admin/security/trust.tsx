import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen, Header, Txt, Button, Field } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { sipAdminApi, type AdminTrustView, type PlatformRole } from '../../../modules/sipAdmin'
import { StaffGate, ChipRow, ReasonSheet, Section, RiskPill, when } from '../../../features/admin/AdminUi'
import { trustIdLooksValid } from '../../../features/security/sipModel'

const CLASSES = ['AUTO', 'VERIFIED', 'TRUSTED', 'UNVERIFIED', 'UNDER_REVIEW', 'SUSPICIOUS', 'RESTRICTED'] as const
type Cls = (typeof CLASSES)[number]

/**
 * Super Admin → Trust ID lookup. Looking someone up needs a reason (audited). Identity (VERIFIED) and trust are
 * kept apart, as the brief asks. SUSPICIOUS and RESTRICTED by hand need a Super Admin (the server checks);
 * AUTO hands the account back to the rules.
 */
export default function TrustLookup() {
  return <StaffGate title="Trust ID lookup">{(role) => <Lookup role={role} />}</StaffGate>
}

function Lookup({ role }: { role: PlatformRole }) {
  const t = useTheme()
  const router = useRouter()
  const p = useLocalSearchParams<{ q?: string }>()
  const [q, setQ] = useState(p.q ?? '')
  const [asking, setAsking] = useState(false)
  const [found, setFound] = useState<AdminTrustView | null>(null)
  const [cls, setCls] = useState<Cls>('AUTO')
  const [classifying, setClassifying] = useState(false)
  const query = q.trim()
  const looksOk = /^[0-9a-f-]{36}$/i.test(query) || trustIdLooksValid(query.toUpperCase())
  const superOnly = cls === 'SUSPICIOUS' || cls === 'RESTRICTED'
  const v = found?.trust
  return (
    <Screen>
      <Header title="Trust ID lookup" onBack={() => router.back()} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.spacing.lg, gap: 12, paddingBottom: 40 }}>
        <Field label="Trust ID or user id" value={q} onChangeText={setQ} autoCapitalize="characters" autoCorrect={false} placeholder="EXI-IND-XXXX-XXXXX" />
        {!!query && !looksOk && <Txt size="xs" color={t.colors.danger}>That doesn’t look like a Trust ID (EXI-IND-XXXX-XXXXX) or a user id.</Txt>}
        <Button title="Look up" variant="gradient" icon="search-outline" disabled={!looksOk} onPress={() => setAsking(true)} />
        {found && v && (
          <>
            <Section title={found.displayName || 'Account'} right={<Txt size="xs" muted>{v.trustId}</Txt>}>
              <Txt size="sm">Status: <Txt size="sm" weight="800">{v.classification}</Txt>{v.reviewedByPerson ? ' (set by a reviewer)' : ' (from the rules)'}</Txt>
              {v.reasons.map((r) => <Txt key={r.code} size="sm" color={t.colors.textMuted}>• {r.text}</Txt>)}
              <Txt size="xs" muted>{[v.country ?? '', `joined ${when(v.accountCreatedAt)}`, `security: ${v.securityStatus}`, `${v.incidentsOpen} open incidents`].filter(Boolean).join(' · ')}</Txt>
              <Txt size="sm">Identity checks: {v.verifications.length ? v.verifications.map((x) => `${x.method} ${x.status.toLowerCase()}`).join(', ') : 'none'}</Txt>
            </Section>
            {v.devices.length > 0 && (
              <Section title="Devices">
                {v.devices.map((d) => (
                  <View key={d.deviceId} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }}>
                    <View style={{ flex: 1 }}>
                      <Txt size="sm">{d.name || d.platform}</Txt>
                      <Txt size="xs" muted>{[`score ${d.score}`, d.lastSeenAt ? `seen ${when(d.lastSeenAt)}` : '', ...d.reasons.map((r) => r.text)].filter(Boolean).join(' · ')}</Txt>
                    </View>
                    <RiskPill risk={d.level === 'RISKY' ? 'HIGH' : d.level === 'NEW' ? 'MEDIUM' : 'LOW'} />
                  </View>
                ))}
              </Section>
            )}
            <Section title="Change status">
              <ChipRow options={CLASSES} value={cls} onChange={setCls} label={(c) => (c === 'AUTO' ? 'automatic' : c.replace('_', ' ').toLowerCase())} />
              {superOnly && role !== 'SUPER_ADMIN' && <Txt size="xs" color={t.colors.danger}>Only a Super Admin can mark an account suspicious or restricted.</Txt>}
              <Txt size="xs" muted>Verified means identity checks passed; it never means trusted on its own.</Txt>
              <Button title="Save status" variant={superOnly ? 'danger' : 'secondary'} disabled={superOnly && role !== 'SUPER_ADMIN'} onPress={() => setClassifying(true)} />
            </Section>
          </>
        )}
      </ScrollView>
      {asking && (
        <ReasonSheet title="Look up this account" body="Why are you looking this person up? This is recorded in the audit log." action="Look up"
          onSubmit={async (reason) => { setFound(await sipAdminApi.trust(query, reason)) }} onClose={() => setAsking(false)} />
      )}
      {classifying && found && (
        <ReasonSheet title={`Set status: ${cls === 'AUTO' ? 'automatic' : cls}`} body="The reason is shown to reviewers and saved in the audit log." action="Save" danger={superOnly}
          onSubmit={async (reason) => { const next = await sipAdminApi.classify(found.userId, cls, reason); setFound({ ...found, trust: next }) }}
          onClose={() => setClassifying(false)} />
      )}
    </Screen>
  )
}
