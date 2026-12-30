import { useState } from 'react'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { View, ScrollView, Switch, Pressable, Alert, ActivityIndicator, Modal, FlatList } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { presenceApi } from '../../modules/presence'
import { privacyApi } from '../../modules/privacy'
import { useContacts } from '../../hooks/useMe'
import type { LastSeenVisibility, OnlineVisibility, PresenceSettingsView } from '../../modules/types'
import { usePxT, type PxKey } from '../../core/i18n/extra/privacyx'
import { errorMessage } from '../../shared/errors'

const LAST_SEEN: { v: LastSeenVisibility; k: PxKey }[] = [
  { v: 'EVERYONE', k: 'px.lsEveryone' }, { v: 'CONTACTS', k: 'px.lsContacts' }, { v: 'CONTACTS_EXCEPT', k: 'px.lsExcept' }, { v: 'NOBODY', k: 'px.lsNobody' }
]
const ONLINE: { v: OnlineVisibility; k: PxKey }[] = [{ v: 'EVERYONE', k: 'px.onlineEveryone' }, { v: 'SAME_AS_LAST_SEEN', k: 'px.onlineSame' }]

/** Personal presence privacy. Enforced by the server; group admins can never override any of it. */
export default function PresencePrivacy() {
  const t = useTheme()
  const p = usePxT()
  const router = useRouter()
  const qc = useQueryClient()
  const pres = useQuery({ queryKey: ['privacy', 'presence'], queryFn: presenceApi.mine })
  const policy = useQuery({ queryKey: ['privacy', 'policy'], queryFn: privacyApi.policy })
  const [busy, setBusy] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const s = pres.data

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key)
    try { await fn() } catch (e) { Alert.alert(p('px.saveFailed'), errorMessage(e)) } finally { setBusy(null) }
  }
  const setPres = (patch: Parameters<typeof presenceApi.update>[0], key: string) => run(key, async () => {
    qc.setQueryData(['privacy', 'presence'], await presenceApi.update(patch))
  })

  const Option = <V extends string>({ value, current, label, onPick }: { value: V; current?: V; label: string; onPick: (v: V) => void }) => (
    <Pressable onPress={() => onPick(value)} disabled={!!busy} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={12}>
        <Ionicons name={current === value ? 'radio-button-on' : 'radio-button-off'} size={22} color={current === value ? t.colors.primary : t.colors.textFaint} />
        <Txt weight="600" style={{ flex: 1 }}>{label}</Txt>
        {value === 'CONTACTS_EXCEPT' && current === value && <Txt size="sm" muted>{s?.lastSeenExcept.length ?? 0} {p('px.exceptCount')}</Txt>}
      </Row>
    </Pressable>
  )

  return (
    <Screen>
      <Header title={p('px.presenceTitle')} onBack={() => router.back()} />
      {pres.isLoading ? <ActivityIndicator style={{ marginTop: 40 }} color={t.colors.primary} /> : (
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 40 }}>
          <Txt weight="700" muted size="sm">{p('px.lastSeen').toUpperCase()}</Txt>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {LAST_SEEN.map((o, i) => (
              <View key={o.v}>
                {i > 0 && <Divider />}
                <Option value={o.v} current={s?.lastSeen} label={p(o.k)} onPick={(v) => {
                  if (v === 'CONTACTS_EXCEPT') { void setPres({ lastSeen: v }, 'ls').then(() => setPicking(true)); return }
                  void setPres({ lastSeen: v }, 'ls')
                }} />
              </View>
            ))}
          </Card>
          {s?.lastSeen === 'CONTACTS_EXCEPT' && (
            <Button title={p('px.exceptPick')} variant="secondary" icon="person-remove-outline" onPress={() => setPicking(true)} />
          )}

          <Txt weight="700" muted size="sm" style={{ marginTop: 8 }}>{p('px.onlineWho').toUpperCase()}</Txt>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {ONLINE.map((o, i) => (
              <View key={o.v}>
                {i > 0 && <Divider />}
                <Option value={o.v} current={s?.online} label={p(o.k)} onPick={(v) => void setPres({ online: v }, 'on')} />
              </View>
            ))}
          </Card>

          <Card style={{ padding: 0, overflow: 'hidden', marginTop: 8 }}>
            <Row style={{ padding: t.spacing.md, alignItems: 'flex-start' }} gap={12}>
              <View style={{ flex: 1 }}><Txt weight="600">{p('px.readReceipts')}</Txt><Txt size="sm" muted>{p('px.readReceiptsHint')}</Txt></View>
              {busy === 'rr' ? <ActivityIndicator color={t.colors.primary} /> : (
                <Switch accessibilityLabel={p('px.readReceipts')} value={!!policy.data?.readReceiptsEnabled} disabled={!policy.data || !!busy} trackColor={{ true: t.colors.primary }}
                  onValueChange={(v) => void run('rr', async () => { qc.setQueryData(['privacy', 'policy'], await privacyApi.update({ readReceiptsEnabled: v, expectedVersion: policy.data?.version })) })} />
              )}
            </Row>
            <Divider />
            <Row style={{ padding: t.spacing.md, alignItems: 'flex-start' }} gap={12}>
              <View style={{ flex: 1 }}><Txt weight="600">{p('px.typingMine')}</Txt><Txt size="sm" muted>{p('px.typingMineHint')}</Txt></View>
              {busy === 'ty' ? <ActivityIndicator color={t.colors.primary} /> : (
                <Switch accessibilityLabel={p('px.typingMine')} value={s?.typingIndicators ?? true} disabled={!s || !!busy} trackColor={{ true: t.colors.primary }} onValueChange={(v) => void setPres({ typingIndicators: v }, 'ty')} />
              )}
            </Row>
          </Card>
        </ScrollView>
      )}
      <ExceptPicker visible={picking} initial={s?.lastSeenExcept ?? []} onClose={() => setPicking(false)}
        onSave={(ids) => run('ex', async () => { qc.setQueryData<PresenceSettingsView>(['privacy', 'presence'], await presenceApi.setExcept(ids)); setPicking(false) })} />
    </Screen>
  )
}

function ExceptPicker({ visible, initial, onClose, onSave }: { visible: boolean; initial: string[]; onClose: () => void; onSave: (ids: string[]) => void }) {
  const t = useTheme()
  const p = usePxT()
  const { contacts } = useContacts()
  const [sel, setSel] = useState<string[]>(initial)
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} onShow={() => setSel(initial)}>
      <Screen edges={['top', 'bottom']}>
        <Header title={p('px.exceptPick')} onBack={onClose} />
        <FlatList data={contacts} keyExtractor={(c) => c.userId} contentContainerStyle={{ paddingHorizontal: t.spacing.lg }}
          renderItem={({ item }) => {
            const on = sel.includes(item.userId)
            return (
              <Pressable onPress={() => setSel((x) => (on ? x.filter((i) => i !== item.userId) : [...x, item.userId]))}>
                <Row style={{ paddingVertical: 10 }}>
                  <PeerAvatar name={item.alias || item.displayName || '?'} id={item.userId} size={44} />
                  <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>{item.alias || item.displayName || '—'}</Txt>
                  <Ionicons name={on ? 'remove-circle' : 'ellipse-outline'} size={24} color={on ? t.colors.danger : t.colors.textFaint} />
                </Row>
              </Pressable>
            )
          }} />
        <View style={{ padding: t.spacing.lg }}><Button title={`${p('px.done')}${sel.length ? ` · ${sel.length}` : ''}`} variant="gradient" onPress={() => onSave(sel)} /></View>
      </Screen>
    </Modal>
  )
}
