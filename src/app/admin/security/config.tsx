import { useState } from 'react'
import { ScrollView, Switch, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader, Empty, Button } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { sipAdminApi, type PlatformRole, type PolicyView } from '../../../modules/sipAdmin'
import { StaffGate, ChipRow, ReasonSheet, Section, when } from '../../../features/admin/AdminUi'
import { settingEditor, settingLabel, parseCountries, parseWhole, settingsToSave } from '../../../features/admin/sipAdminModel'
import { errorMessage } from '../../../shared/errors'

const RETENTION_LABEL: Record<string, string> = {
  detection_events: 'Detection events', security_alerts: 'Security alerts', fingerprints: 'Message fingerprints',
  incidents: 'Incidents', forward_events: 'Forward records', login_events: 'Sign-in records',
}

/**
 * Super Admin → Security configuration: every protection's ON/OFF switch and thresholds, and how long each kind
 * of record is kept. Platform admins can read it; only a Super Admin can change it (server-checked). Every
 * change needs a reason and is versioned and audited.
 */
export default function SecurityConfig() {
  return <StaffGate title="Security configuration">{(role) => <Config role={role} />}</StaffGate>
}

function Config({ role }: { role: PlatformRole }) {
  const t = useTheme()
  const router = useRouter()
  const editable = role === 'SUPER_ADMIN'
  const policies = useQuery({ queryKey: ['sipAdmin', 'policies'], queryFn: sipAdminApi.policies })
  const retention = useQuery({ queryKey: ['sipAdmin', 'retention'], queryFn: sipAdminApi.retention })
  return (
    <Screen>
      <Header title="Security configuration" subtitle={editable ? 'Super Admin' : 'Read only'} onBack={() => router.back()} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.spacing.lg, gap: 12, paddingBottom: 48 }}>
        {!editable && <Txt size="sm" muted>Only a Super Admin can change these settings.</Txt>}
        {policies.isLoading ? <Loader /> : policies.isError || !policies.data ? (
          <Empty icon="cloud-offline-outline" title="Couldn't load the policies" message={errorMessage(policies.error)} actionTitle="Try again" onAction={() => void policies.refetch()} />
        ) : policies.data.map((p) => <PolicyCard key={`${p.key}:${p.version}`} p={p} editable={editable} />)}
        <RetentionCard rows={retention.data ?? []} editable={editable} />
      </ScrollView>
    </Screen>
  )
}

function PolicyCard({ p, editable }: { p: PolicyView; editable: boolean }) {
  const t = useTheme()
  const qc = useQueryClient()
  const [enabled, setEnabled] = useState(p.enabled)
  const [edits, setEdits] = useState<Record<string, unknown>>({})
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [ask, setAsk] = useState<'save' | 'reset' | null>(null)
  const value = (k: string) => (k in edits ? edits[k] : p.settings[k])
  const dirty = enabled !== p.enabled || Object.keys(edits).length > 0
  const valid = Object.keys(errors).length === 0
  const setText = (k: string, raw: string, parse: (s: string) => unknown | null, msg: string) => {
    setTexts((s) => ({ ...s, [k]: raw }))
    const v = parse(raw)
    if (v === null) setErrors((e) => ({ ...e, [k]: msg }))
    else {
      setErrors((e) => { const n = { ...e }; delete n[k]; return n })
      setEdits((s) => ({ ...s, [k]: v }))
    }
  }
  const done = (next: PolicyView[]) => {
    qc.setQueryData(['sipAdmin', 'policies'], next)
    void qc.invalidateQueries({ queryKey: ['sipAdmin', 'dashboard'] })
  }
  const keys = Object.keys({ ...p.defaults, ...p.settings })
  return (
    <Section title={p.label} right={<Switch value={enabled} disabled={!editable} onValueChange={setEnabled} accessibilityLabel={`${p.label} on or off`} />}>
      <Txt size="sm" muted>{p.help}</Txt>
      {keys.map((k) => {
        const ed = settingEditor(p.key, k, p.defaults[k] ?? p.settings[k])
        const v = value(k)
        return (
          <View collapsable={false} key={k} style={{ gap: 4, opacity: enabled ? 1 : 0.5 }}>
            <Txt size="sm" weight="600">{settingLabel(k)}</Txt>
            {ed.type === 'bool' ? (
              <Switch value={!!v} disabled={!editable} onValueChange={(on) => setEdits((s) => ({ ...s, [k]: on }))} accessibilityLabel={settingLabel(k)} />
            ) : ed.type === 'choice' ? (
              <ChipRow options={ed.options} value={String(v)} onChange={(o) => { if (editable) setEdits((s) => ({ ...s, [k]: o })) }} />
            ) : (
              <TextInput editable={editable} accessibilityLabel={settingLabel(k)}
                value={k in texts ? texts[k] : ed.type === 'countries' ? (Array.isArray(v) ? v.join(', ') : '') : String(v ?? '')}
                keyboardType={ed.type === 'number' ? 'number-pad' : 'default'} autoCapitalize={ed.type === 'countries' ? 'characters' : 'none'}
                placeholder={ed.type === 'countries' ? 'IN, AE' : undefined} placeholderTextColor={t.colors.textFaint}
                onChangeText={(raw) => ed.type === 'number' ? setText(k, raw, parseWhole, 'A whole number from 0 to 1,000,000.')
                  : ed.type === 'countries' ? setText(k, raw, parseCountries, 'Two-letter country codes, separated by commas.')
                    : setText(k, raw, (s) => s, '')}
                style={{ borderRadius: 10, borderWidth: 1, borderColor: errors[k] ? t.colors.danger : t.colors.border, color: t.colors.text, paddingHorizontal: 10, paddingVertical: 8 }} />
            )}
            {!!errors[k] && <Txt size="xs" color={t.colors.danger}>{errors[k]}</Txt>}
          </View>
        )
      })}
      <Txt size="xs" muted>{p.overridden ? `Changed from the default · version ${p.version}${p.updatedAt ? ' · ' + when(p.updatedAt) : ''}` : 'Default settings'}</Txt>
      {editable && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button style={{ flex: 1 }} title="Save" variant="gradient" disabled={!dirty || !valid} onPress={() => setAsk('save')} />
          {p.overridden && <Button style={{ flex: 1 }} title="Back to default" variant="ghost" onPress={() => setAsk('reset')} />}
        </View>
      )}
      {ask && (
        <ReasonSheet title={ask === 'save' ? `Save "${p.label}"` : `Reset "${p.label}" to default`}
          body={!enabled && p.enabled ? 'This turns the protection OFF for everyone.' : 'The change applies to every ExiWave user within a minute.'}
          action={ask === 'save' ? 'Save' : 'Reset'} danger={!enabled && p.enabled}
          onSubmit={async (reason) => {
            done(ask === 'save' ? await sipAdminApi.savePolicy(p.key, enabled, settingsToSave(p.settings, edits), reason) : await sipAdminApi.resetPolicy(p.key, reason))
          }}
          onClose={() => setAsk(null)} />
      )}
    </Section>
  )
}

function RetentionCard({ rows, editable }: { rows: { key: string; days: number; updatedAt: string | null }[]; editable: boolean }) {
  const t = useTheme()
  const qc = useQueryClient()
  const [days, setDays] = useState<Record<string, string>>({})
  const [ask, setAsk] = useState(false)
  const parsed: Record<string, number> = {}
  let bad = false
  for (const [k, s] of Object.entries(days)) {
    const n = parseWhole(s)
    if (n === null || n < 7 || n > 3650) bad = true
    else parsed[k] = n
  }
  return (
    <Section title="Data retention">
      <Txt size="sm" muted>Records older than this are deleted every night (7 to 3650 days).</Txt>
      {rows.map((r) => (
        <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Txt size="sm" style={{ flex: 1 }}>{RETENTION_LABEL[r.key] ?? r.key}</Txt>
          <TextInput editable={editable} keyboardType="number-pad" value={days[r.key] ?? String(r.days)} accessibilityLabel={`${RETENTION_LABEL[r.key] ?? r.key} days`}
            onChangeText={(s) => setDays((d) => ({ ...d, [r.key]: s }))}
            style={{ width: 80, textAlign: 'right', borderRadius: 10, borderWidth: 1, borderColor: t.colors.border, color: t.colors.text, paddingHorizontal: 10, paddingVertical: 6 }} />
          <Txt size="sm" muted>days</Txt>
        </View>
      ))}
      {bad && <Txt size="xs" color={t.colors.danger}>Each value must be a whole number from 7 to 3650.</Txt>}
      {editable && <Button title="Save retention" variant="secondary" disabled={bad || Object.keys(parsed).length === 0} onPress={() => setAsk(true)} />}
      {ask && (
        <ReasonSheet title="Save retention" body="Shorter periods delete existing records at the next nightly run." action="Save"
          onSubmit={async (reason) => { qc.setQueryData(['sipAdmin', 'retention'], await sipAdminApi.saveRetention(parsed, reason)); setDays({}) }}
          onClose={() => setAsk(false)} />
      )}
    </Section>
  )
}
