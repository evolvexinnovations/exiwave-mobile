import { useMemo, useState } from 'react'
import { View, FlatList, Pressable, Modal, Switch, Alert, TextInput } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider, Button } from '../../ui/components'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useTheme, FEATURE } from '../../ui/theme'
import { privacyApi } from '../../modules/privacy'
import type { Channel, PersonRuleView } from '../../modules/types'
import { useContacts } from '../../hooks/useMe'
import { TimeField } from '../../features/privacy/TimePicker'
import { errorMessage } from '../../shared/errors'
import { useT, type StringKey } from '../../core/i18n'

/**
 * Restrict several people at once. Pick contacts → choose a rule → it is applied to each selected
 * person for the chosen channels (messages / voice / video). Existing rules are summarised on each
 * row; tapping a row opens that person's full per-chat screen.
 */
type Mode = 'default' | 'always' | 'never' | 'window'
const CH: { ch: Channel; label: StringKey; short: StringKey }[] = [
  { ch: 'MESSAGE', label: 'restrict.messages', short: 'restrict.short.msg' },
  { ch: 'CALL', label: 'restrict.voiceCalls', short: 'restrict.short.call' },
  { ch: 'VIDEO_CALL', label: 'restrict.videoCalls', short: 'restrict.short.video' }
]

function summary(rules: PersonRuleView[], tr: (k: StringKey) => string): string {
  if (rules.length === 0) return ''
  return rules.map((r) => {
    const short = CH.find((c) => c.ch === r.channel)?.short
    const name = short ? tr(short) : r.channel
    if (!r.allow) return `${name}: ${tr('restrict.sum.never')}`
    if (r.windowStart && r.windowEnd) return `${name}: ${r.windowStart.slice(0, 5)}–${r.windowEnd.slice(0, 5)}`
    return `${name}: ${tr('restrict.sum.always')}`
  }).join(' · ')
}

export default function RestrictPeople() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const { contacts } = useContacts()
  const policy = useQuery({ queryKey: ['policy'], queryFn: privacyApi.policy })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [sheet, setSheet] = useState(false)
  const [onlyRestricted, setOnlyRestricted] = useState(false)

  const rulesByUser = useMemo(() => {
    const m = new Map<string, PersonRuleView[]>()
    for (const r of policy.data?.people ?? []) m.set(r.userId, [...(m.get(r.userId) ?? []), r])
    return m
  }, [policy.data])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return contacts
      .filter((c) => !onlyRestricted || rulesByUser.has(c.userId))
      .filter((c) => !q || `${c.alias ?? ''} ${c.displayName}`.toLowerCase().includes(q))
      .sort((a, b) => (a.alias || a.displayName).localeCompare(b.alias || b.displayName))
  }, [contacts, query, onlyRestricted, rulesByUser])

  function toggle(id: string) { setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n }) }

  async function apply(channels: Channel[], mode: Mode, start: string, end: string, bypassQuiet: boolean) {
    setSheet(false)
    const ids = [...selected]
    try {
      for (const id of ids) {
        for (const ch of channels) {
          if (mode === 'default') { await privacyApi.removePerson(id, ch).catch(() => {}); continue }
          if (mode === 'never') { await privacyApi.setPerson(id, { channel: ch, allow: false, bypassSchedule: false, bypassQuietHours: false, windowStart: null, windowEnd: null }); continue }
          await privacyApi.setPerson(id, { channel: ch, allow: true, bypassSchedule: mode === 'always', bypassQuietHours: bypassQuiet, windowStart: mode === 'window' ? `${start}:00` : null, windowEnd: mode === 'window' ? `${end}:00` : null })
        }
      }
      await qc.invalidateQueries({ queryKey: ['policy'] })
      setSelected(new Set())
      Alert.alert(tr('common.done'), ids.length === 1 ? tr('restrict.appliedOne') : tr('restrict.applied').replace('{n}', String(ids.length)))
    } catch (e) { Alert.alert(tr('restrict.notFullyApplied'), errorMessage(e)) }
  }

  return (
    <Screen>
      <Header title={tr('restrict.peopleTitle')} subtitle={selected.size ? tr('restrict.selected').replace('{n}', String(selected.size)) : tr('restrict.pickHint')} onBack={() => router.back()}
        right={<Pressable onPress={() => setOnlyRestricted((v) => !v)} hitSlop={8}><Ionicons name={onlyRestricted ? 'funnel' : 'funnel-outline'} size={22} color={onlyRestricted ? FEATURE.chats : t.colors.textMuted} /></Pressable>} />
      <Row style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm }}>
        <Row style={{ flex: 1, backgroundColor: t.colors.surface, borderRadius: 14, paddingHorizontal: 14, height: 42, gap: 8, borderWidth: 0.5, borderColor: t.colors.border }}>
          <Ionicons name="search" size={18} color={t.colors.textFaint} />
          <TextInput value={query} onChangeText={setQuery} placeholder={tr('restrict.searchContacts')} placeholderTextColor={t.colors.textFaint} style={{ flex: 1, color: t.colors.text, fontSize: t.font.md }} />
        </Row>
      </Row>
      <FlatList
        data={rows}
        keyExtractor={(c) => c.userId}
        contentContainerStyle={{ paddingBottom: 120 }}
        renderItem={({ item }) => {
          const on = selected.has(item.userId)
          const sum = summary(rulesByUser.get(item.userId) ?? [], tr)
          return (
            <Pressable onPress={() => toggle(item.userId)} onLongPress={() => router.push({ pathname: '/restrict/[id]', params: { id: item.userId } })}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? FEATURE.chats : t.colors.textFaint} />
              <PeerAvatar name={item.alias || item.displayName} id={item.userId} size={44} />
              <View style={{ flex: 1 }}>
                <Txt weight="600" numberOfLines={1}>{item.alias || item.displayName}</Txt>
                <Txt size="xs" color={sum ? FEATURE.exi : t.colors.textFaint} numberOfLines={1}>{sum || tr('restrict.none')}</Txt>
              </View>
              <Pressable onPress={() => router.push({ pathname: '/restrict/[id]', params: { id: item.userId } })} hitSlop={8}><Ionicons name="options-outline" size={20} color={t.colors.textMuted} /></Pressable>
            </Pressable>
          )
        }}
        ListEmptyComponent={<View style={{ padding: 40, alignItems: 'center' }}><Txt muted>{onlyRestricted ? tr('restrict.noneRestricted') : tr('restrict.noContacts')}</Txt></View>}
      />
      {selected.size > 0 && (
        <View style={{ position: 'absolute', left: t.spacing.lg, right: t.spacing.lg, bottom: 24, flexDirection: 'row', gap: 10 }}>
          <Button title={tr('restrict.clear')} onPress={() => setSelected(new Set())} style={{ flex: 1 }} />
          <Button title={tr('restrict.applyTo').replace('{n}', String(selected.size))} variant="gradient" onPress={() => setSheet(true)} style={{ flex: 2 }} />
        </View>
      )}
      <RuleSheet visible={sheet} onClose={() => setSheet(false)} onApply={apply} tz={policy.data?.timezone ?? tr('restrict.yourTz')} />
    </Screen>
  )
}

function RuleSheet({ visible, onClose, onApply, tz }: { visible: boolean; onClose: () => void; onApply: (channels: Channel[], mode: Mode, start: string, end: string, bypassQuiet: boolean) => void; tz: string }) {
  const t = useTheme()
  const tr = useT()
  const [channels, setChannels] = useState<Set<Channel>>(new Set(['MESSAGE', 'CALL', 'VIDEO_CALL']))
  const [mode, setMode] = useState<Mode>('window')
  const [start, setStart] = useState('09:00')
  const [end, setEnd] = useState('21:00')
  const [bypassQuiet, setBypassQuiet] = useState(false)
  const toggleCh = (c: Channel) => setChannels((s) => { const n = new Set(s); n.has(c) ? n.delete(c) : n.add(c); return n })
  const MODES: [Mode, StringKey][] = [['always', 'restrict.mode.always'], ['window', 'restrict.mode.window'], ['never', 'restrict.mode.never'], ['default', 'restrict.mode.remove']]
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: t.spacing.lg, paddingBottom: 32, gap: 12 }}>
          <Txt weight="800" size="lg">{tr('restrict.applySelected')}</Txt>
          <Txt size="sm" muted>{tr('restrict.appliesTo')}</Txt>
          <Row gap={8}>
            {CH.map((c) => (
              <Pressable key={c.ch} onPress={() => toggleCh(c.ch)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: channels.has(c.ch) ? FEATURE.chats : t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border }}>
                <Txt size="sm" weight="600" color={channels.has(c.ch) ? '#fff' : t.colors.textMuted}>{tr(c.label)}</Txt>
              </Pressable>
            ))}
          </Row>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {MODES.map(([m, label], i) => (
              <View key={m}>
                {i > 0 && <Divider />}
                <Pressable onPress={() => setMode(m)} style={{ padding: t.spacing.md }}>
                  <Row gap={12}>
                    <Ionicons name={mode === m ? 'radio-button-on' : 'radio-button-off'} size={20} color={mode === m ? FEATURE.chats : t.colors.textFaint} />
                    <Txt weight="600" color={m === 'never' ? t.colors.danger : undefined}>{tr(label)}</Txt>
                  </Row>
                </Pressable>
                {m === 'window' && mode === 'window' && (
                  <View style={{ paddingHorizontal: t.spacing.md + 32, paddingBottom: 10, gap: 8 }}>
                    <Row><Txt weight="600" style={{ flex: 1 }}>{tr('privacy.from')}</Txt><TimeField value={start} onChange={setStart} /></Row>
                    <Row><Txt weight="600" style={{ flex: 1 }}>{tr('privacy.to')}</Txt><TimeField value={end} onChange={setEnd} /></Row>
                    <Txt size="xs" faint>{tr('restrict.everyDayIn').replace('{tz}', tz)}</Txt>
                  </View>
                )}
              </View>
            ))}
          </Card>
          {(mode === 'always' || mode === 'window') && (
            <Row>
              <Txt weight="600" style={{ flex: 1 }}>{tr('restrict.bypassQuiet')}</Txt>
              <Switch accessibilityLabel={tr('restrict.bypassQuiet')} value={bypassQuiet} onValueChange={setBypassQuiet} trackColor={{ true: t.colors.primary }} />
            </Row>
          )}
          <Button title={tr('restrict.apply')} variant="gradient" disabled={channels.size === 0} onPress={() => onApply([...channels], mode, start, end, bypassQuiet)} />
        </Pressable>
      </Pressable>
    </Modal>
  )
}
