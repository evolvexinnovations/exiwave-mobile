import { useMemo, useState } from 'react'
import { View, ScrollView, Pressable, Switch, Alert, ActivityIndicator } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider, Button } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { privacyApi } from '../../modules/privacy'
import type { Channel, PersonRuleView } from '../../modules/types'
import { useDisplayName } from '../../features/chat/names'
import { TimeField } from '../../features/privacy/TimePicker'
import { errorMessage } from '../../shared/errors'
import { useT, type StringKey } from '../../core/i18n'

/**
 * Per-chat restrictions ("what can THIS person do with me"): for messages, voice calls and video
 * calls separately — Always / Never / Only between two times (daily, your timezone) — plus whether
 * they may bypass your quiet hours / DND. Enforced by the server, so the other side simply can't
 * message or call outside what you allow.
 */
type Mode = 'default' | 'always' | 'never' | 'window'
const CHANNELS: { ch: Channel; icon: keyof typeof Ionicons.glyphMap; title: StringKey; hint: StringKey; never: StringKey }[] = [
  { ch: 'MESSAGE', icon: 'chatbubble-outline', title: 'restrict.messages', hint: 'restrict.ch.messagesHint', never: 'restrict.never.message' },
  { ch: 'CALL', icon: 'call-outline', title: 'restrict.voiceCalls', hint: 'restrict.ch.voiceHint', never: 'restrict.never.call' },
  { ch: 'VIDEO_CALL', icon: 'videocam-outline', title: 'restrict.videoCalls', hint: 'restrict.ch.videoHint', never: 'restrict.never.video' }
]

type Draft = { mode: Mode; start: string; end: string; bypassQuiet: boolean }

function fromRule(r: PersonRuleView | undefined): Draft {
  if (!r) return { mode: 'default', start: '09:00', end: '21:00', bypassQuiet: false }
  if (!r.allow) return { mode: 'never', start: '09:00', end: '21:00', bypassQuiet: false }
  if (r.windowStart && r.windowEnd) return { mode: 'window', start: r.windowStart.slice(0, 5), end: r.windowEnd.slice(0, 5), bypassQuiet: r.bypassQuietHours }
  return { mode: 'always', start: '09:00', end: '21:00', bypassQuiet: r.bypassQuietHours }
}

export default function RestrictPerson() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const { id } = useLocalSearchParams<{ id: string }>()
  const name = useDisplayName(id)
  const policy = useQuery({ queryKey: ['policy'], queryFn: privacyApi.policy })
  // Edits on top of the saved rules (derived until the user changes something).
  const [edited, setEdited] = useState<Record<Channel, Draft> | null>(null)
  const [saving, setSaving] = useState(false)

  const initial = useMemo<Record<Channel, Draft> | null>(() => {
    if (!policy.data) return null
    const mine = policy.data.people.filter((p) => p.userId === id)
    return {
      MESSAGE: fromRule(mine.find((p) => p.channel === 'MESSAGE')),
      CALL: fromRule(mine.find((p) => p.channel === 'CALL')),
      VIDEO_CALL: fromRule(mine.find((p) => p.channel === 'VIDEO_CALL'))
    }
  }, [policy.data, id])
  const drafts = edited ?? initial

  function update(ch: Channel, patch: Partial<Draft>) { setEdited((d) => { const base = d ?? initial; return base ? { ...base, [ch]: { ...base[ch], ...patch } } : base }) }

  async function save() {
    if (!drafts || !id) return
    setSaving(true)
    try {
      for (const ch of ['MESSAGE', 'CALL', 'VIDEO_CALL'] as Channel[]) {
        const d = drafts[ch]
        if (d.mode === 'default') { await privacyApi.removePerson(id, ch).catch(() => {}); continue }
        if (d.mode === 'never') { await privacyApi.setPerson(id, { channel: ch, allow: false, bypassSchedule: false, bypassQuietHours: false, windowStart: null, windowEnd: null }); continue }
        await privacyApi.setPerson(id, {
          channel: ch, allow: true, bypassSchedule: d.mode === 'always', bypassQuietHours: d.bypassQuiet,
          windowStart: d.mode === 'window' ? `${d.start}:00` : null, windowEnd: d.mode === 'window' ? `${d.end}:00` : null
        })
      }
      await qc.invalidateQueries({ queryKey: ['policy'] })
      router.back()
    } catch (e) { Alert.alert(tr('common.notSaved'), errorMessage(e)) }
    finally { setSaving(false) }
  }

  const tz = policy.data?.timezone ?? tr('restrict.yourTz')
  return (
    <Screen>
      <Header title={tr('restrict.title').replace('{name}', name)} subtitle={tr('restrict.subtitle')} onBack={() => router.back()} />
      {!drafts ? <View style={{ padding: 40, alignItems: 'center' }}><ActivityIndicator color={t.colors.primary} /></View> : (
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
          <Txt muted size="sm">{tr('restrict.intro').replace('{name}', name)}</Txt>
          {CHANNELS.map(({ ch, icon, title, hint, never }) => {
            const d = drafts[ch]
            return (
              <Card key={ch} style={{ padding: 0, overflow: 'hidden' }}>
                <Row style={{ padding: t.spacing.md }} gap={10}>
                  <Ionicons name={icon} size={20} color={FEATURE.chats} />
                  <View style={{ flex: 1 }}><Txt weight="700">{tr(title)}</Txt><Txt size="xs" muted>{tr(hint)}</Txt></View>
                </Row>
                <Divider />
                {([
                  ['default', tr('restrict.mode.default'), tr('restrict.mode.defaultHint')],
                  ['always', tr('restrict.mode.always'), tr('restrict.mode.alwaysHint')],
                  ['window', tr('restrict.mode.window'), tr('restrict.everyDayIn').replace('{tz}', tz)],
                  ['never', tr('restrict.mode.never'), tr(never).replace('{name}', name)]
                ] as [Mode, string, string][]).map(([mode, label, sub]) => (
                  <View key={mode}>
                    <Pressable onPress={() => update(ch, { mode })} style={({ pressed }) => [{ paddingHorizontal: t.spacing.md, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                      <Row gap={12}>
                        <Ionicons name={d.mode === mode ? 'radio-button-on' : 'radio-button-off'} size={20} color={d.mode === mode ? FEATURE.chats : t.colors.textFaint} />
                        <View style={{ flex: 1 }}><Txt weight="600" color={mode === 'never' ? t.colors.danger : undefined}>{label}</Txt><Txt size="xs" muted>{sub}</Txt></View>
                      </Row>
                    </Pressable>
                    {mode === 'window' && d.mode === 'window' && (
                      <View style={{ paddingHorizontal: t.spacing.md + 32, paddingBottom: 10, gap: 8 }}>
                        <Row><Txt weight="600" style={{ flex: 1 }}>{tr('privacy.from')}</Txt><TimeField value={d.start} onChange={(v) => update(ch, { start: v })} /></Row>
                        <Row><Txt weight="600" style={{ flex: 1 }}>{tr('privacy.to')}</Txt><TimeField value={d.end} onChange={(v) => update(ch, { end: v })} /></Row>
                        <Txt size="xs" faint>{tr('restrict.overnight')}</Txt>
                      </View>
                    )}
                  </View>
                ))}
                {(d.mode === 'always' || d.mode === 'window') && (<>
                  <Divider />
                  <Row style={{ padding: t.spacing.md }}>
                    <Ionicons name="moon-outline" size={18} color={t.colors.textMuted} />
                    <Txt weight="600" style={{ flex: 1, marginLeft: 12 }}>{tr('restrict.bypassQuiet')}</Txt>
                    <Switch accessibilityLabel={tr('restrict.bypassQuiet')} value={d.bypassQuiet} onValueChange={(v) => update(ch, { bypassQuiet: v })} trackColor={{ true: t.colors.primary }} />
                  </Row>
                </>)}
              </Card>
            )
          })}
          <Button title={tr('common.save')} variant="gradient" loading={saving} onPress={save} />
          <Txt faint size="xs" style={{ textAlign: 'center', paddingHorizontal: 12 }}>{tr('restrict.tip')}</Txt>
        </ScrollView>
      )}
    </Screen>
  )
}
