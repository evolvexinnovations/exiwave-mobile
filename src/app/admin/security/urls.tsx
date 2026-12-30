import { useState } from 'react'
import { Alert, FlatList, RefreshControl, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader, Empty, Button, Field } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { sipAdminApi } from '../../../modules/sipAdmin'
import { StaffGate, ChipRow, RiskPill, Section, when } from '../../../features/admin/AdminUi'
import { normaliseHost, normaliseUrl } from '../../../features/security/sipModel'
import { errorMessage } from '../../../shared/errors'

const VERDICTS = ['MALICIOUS', 'SUSPICIOUS', 'SAFE'] as const
const CATEGORIES = ['PHISHING', 'MALWARE', 'SCAM', 'SPAM', 'OTHER'] as const
const KINDS = ['HOST', 'URL'] as const

/**
 * Super Admin → Link list (URL reputation). Phones download only 8-character hash prefixes of these entries and
 * check links locally; the address you add is stored as a hash (it appears in the audit log for accountability).
 */
export default function UrlList() {
  return <StaffGate title="Link list">{() => <Urls />}</StaffGate>
}

function Urls() {
  const t = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['sipAdmin', 'urls'], queryFn: () => sipAdminApi.urls(300) })
  const [address, setAddress] = useState('')
  const [kind, setKind] = useState<(typeof KINDS)[number]>('HOST')
  const [verdict, setVerdict] = useState<(typeof VERDICTS)[number]>('MALICIOUS')
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('PHISHING')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const norm = kind === 'HOST' ? normaliseHost(address) : normaliseUrl(address)
  const add = async () => {
    setBusy(true)
    try {
      await sipAdminApi.addUrl({ address: address.trim(), kind, verdict, category, note: note.trim() || undefined })
      setAddress(''); setNote('')
      void qc.invalidateQueries({ queryKey: ['sipAdmin', 'urls'] })
    } catch (e) { Alert.alert('Not added', errorMessage(e)) } finally { setBusy(false) }
  }
  const remove = (id: string) => Alert.alert('Remove from the list?', 'Phones stop warning about it within an hour.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => { void sipAdminApi.removeUrl(id).then(() => qc.invalidateQueries({ queryKey: ['sipAdmin', 'urls'] })).catch((e) => Alert.alert('Not removed', errorMessage(e))) } },
  ])
  return (
    <Screen>
      <Header title="Link list" subtitle={q.data ? `${q.data.length} entries` : undefined} onBack={() => router.back()} />
      <FlatList
        data={q.data ?? []}
        keyExtractor={(e) => e.id}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
        contentContainerStyle={{ padding: t.spacing.lg, gap: 10, flexGrow: 1 }}
        ListHeaderComponent={
          <Section title="Add a link">
            <ChipRow options={KINDS} value={kind} onChange={setKind} label={(k) => (k === 'HOST' ? 'whole site' : 'exact address')} />
            <Field label={kind === 'HOST' ? 'Website (example.com)' : 'Address (https://example.com/login)'} value={address} onChangeText={setAddress} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
            {!!address.trim() && <Txt size="xs" color={norm ? t.colors.textMuted : t.colors.danger}>{norm ? `Stored as: ${norm}` : 'Enter a web address such as example.com.'}</Txt>}
            <ChipRow options={VERDICTS} value={verdict} onChange={setVerdict} label={(v) => v.toLowerCase()} />
            <ChipRow options={CATEGORIES} value={category} onChange={setCategory} label={(c) => c.toLowerCase()} />
            <Field label="Note (optional, staff only)" value={note} onChangeText={setNote} maxLength={300} />
            <Button title="Add to list" variant="gradient" icon="add-circle-outline" disabled={!norm} loading={busy} onPress={() => { void add() }} />
          </Section>
        }
        ListEmptyComponent={q.isLoading ? <Loader /> : q.isError
          ? <Empty icon="cloud-offline-outline" title="Couldn't load" message={errorMessage(q.error)} actionTitle="Try again" onAction={() => void q.refetch()} />
          : <Empty icon="link-outline" title="The list is empty" />}
        renderItem={({ item: e }) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, padding: 10, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border }}>
            <RiskPill risk={e.verdict === 'MALICIOUS' ? 'CRITICAL' : e.verdict === 'SUSPICIOUS' ? 'HIGH' : 'LOW'} />
            <View style={{ flex: 1 }}>
              <Txt size="sm" weight="600">{e.kind.toLowerCase()} · {e.category.toLowerCase()} · {e.prefix}…</Txt>
              <Txt size="xs" muted numberOfLines={2}>{[e.note, e.source.toLowerCase(), `added ${when(e.createdAt)}`, e.expiresAt ? `until ${when(e.expiresAt)}` : ''].filter(Boolean).join(' · ')}</Txt>
            </View>
            <Button title="Remove" variant="ghost" onPress={() => remove(e.id)} />
          </View>
        )}
      />
    </Screen>
  )
}
