import { View, ScrollView, Pressable, FlatList, Alert } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useEffect, useRef, useState } from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Button, IconButton, Divider } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { privacyApi } from '../../modules/privacy'
import { useContacts } from '../../hooks/useMe'
import { TimeField } from '../../features/privacy/TimePicker'
import type { BasePolicy, Channel, PersonRuleView, PolicyView } from '../../modules/types'
import { errorMessage, ApiError } from '../../shared/errors'
import { useT, type StringKey } from '../../core/i18n'

/** Backend sends "HH:mm:ss"; the picker works in "HH:mm". */
const toHHmm = (t?: string | null) => (t ? t.slice(0, 5) : null)
function fmt12(t?: string | null): string {
  const hhmm = toHHmm(t)
  if (!hhmm) return ''
  const [h, m] = hhmm.split(':').map((x) => parseInt(x, 10))
  const am = h < 12
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${am ? 'AM' : 'PM'}`
}

type Verb = 'call' | 'message'
const OPTIONS: { value: BasePolicy; label: StringKey; sub: (v: Verb) => StringKey }[] = [
  { value: 'EVERYONE', label: 'privacy.photo.everyone', sub: (v) => `privacy.ch.everyone.${v}` },
  { value: 'CONTACTS_ONLY', label: 'privacy.base.contactsOnly', sub: (v) => `privacy.ch.contacts.${v}` },
  { value: 'SELECTED_PEOPLE_ONLY', label: 'privacy.base.selectedOnly', sub: (v) => `privacy.ch.selected.${v}` },
  { value: 'NOBODY', label: 'privacy.base.nobody', sub: (v) => `privacy.ch.nobody.${v}` }
]

export default function ChannelPolicy() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const { channel } = useLocalSearchParams<{ channel: 'call' | 'message' }>()
  const ch: Channel = channel === 'call' ? 'CALL' : 'MESSAGE'
  const verb: Verb = ch === 'CALL' ? 'call' : 'message'
  const accent = ch === 'CALL' ? FEATURE.calls : FEATURE.chats
  const { data: p } = useQuery({ queryKey: ['policy'], queryFn: privacyApi.policy })
  const { nameOf } = useContacts()
  const [picker, setPicker] = useState(false)
  const [editing, setEditing] = useState<PersonRuleView | null>(null)

  const current = p ? (ch === 'CALL' ? p.callBase : p.messageBase) : undefined
  const selected = (p?.people ?? []).filter((r) => r.channel === ch && r.allow)

  /**
   * 17 Dec (tester TC26): every change is guarded. Before, a refused save (most often "changed on another device":
   * this phone's copy of the settings was a version behind) was an unhandled error — reported as a crash on the
   * next launch. A version conflict is retried once with the fresh settings; anything else says what went wrong.
   */
  async function guarded(run: () => Promise<unknown>) {
    try { await run() } catch (e) { Alert.alert(tr('common.error'), errorMessage(e)) }
    finally { void qc.invalidateQueries({ queryKey: ['policy'] }) }
  }
  async function setBase(value: BasePolicy) {
    if (!p) return
    const patch = ch === 'CALL' ? { callBase: value } : { messageBase: value }
    await guarded(async () => {
      try { await privacyApi.update({ ...patch, expectedVersion: p.version }) }
      catch (e) {
        if (!(e instanceof ApiError && e.kind === 'CONFLICT')) throw e
        const fresh = await qc.fetchQuery<PolicyView>({ queryKey: ['policy'], queryFn: privacyApi.policy, staleTime: 0 })
        await privacyApi.update({ ...patch, expectedVersion: fresh.version })
      }
    })
  }
  async function addPerson(userId: string) {
    // 18 Dec (crash report, Quiet hours & DND): close the picker FIRST - changing its list while it slides away
    // crashed Android ("addViewAt: failed to insert view").
    setPicker(false)
    await afterSheetClosed() // 29 Dec: and wait until it has finished closing
    await guarded(() => privacyApi.setPerson(userId, { channel: ch, allow: true, bypassSchedule: false, bypassQuietHours: false }))
  }
  async function removePerson(userId: string) {
    await guarded(() => privacyApi.removePerson(userId, ch))
  }
  async function setWindow(userId: string, windowStart: string | null, windowEnd: string | null) {
    await guarded(() => privacyApi.setPerson(userId, { channel: ch, allow: true, bypassSchedule: false, bypassQuietHours: false, windowStart, windowEnd }))
    setEditing(null)
  }

  return (
    <Screen>
      <Header title={tr(ch === 'CALL' ? 'privacy.whoCanCall' : 'privacy.whoCanMessage')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <View style={{ alignItems: 'center', marginBottom: t.spacing.sm }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: accent, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={ch === 'CALL' ? 'call' : 'chatbubble'} size={26} color="#fff" />
          </View>
        </View>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {OPTIONS.map((o, i) => (
            <View key={o.value}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => setBase(o.value)} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row>
                  <View style={{ flex: 1 }}>
                    <Txt weight="600">{tr(o.label)}</Txt>
                    <Txt size="sm" muted>{tr(o.sub(verb))}</Txt>
                  </View>
                  <Ionicons name={current === o.value ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={current === o.value ? accent : t.colors.textFaint} />
                </Row>
              </Pressable>
            </View>
          ))}
        </Card>

        {current === 'SELECTED_PEOPLE_ONLY' && (
          <Card>
            <Row style={{ marginBottom: 8 }}>
              <Txt weight="700" style={{ flex: 1 }}>{tr('privacy.base.selected')} ({selected.length})</Txt>
              <Button title={tr('common.add')} icon="add" color={accent} style={{ height: 34, paddingHorizontal: 14 }} onPress={() => setPicker(true)} />
            </Row>
            {selected.length === 0 && <Txt muted size="sm">{tr(`privacy.noneYet.${verb}`)}</Txt>}
            {selected.map((r) => {
              const windowed = !!r.windowStart && !!r.windowEnd
              return (
                <Row key={r.userId} style={{ paddingVertical: 8 }}>
                  <PeerAvatar name={nameOf(r.userId)} id={r.userId} size={40} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="600">{nameOf(r.userId)}</Txt>
                    <Txt size="xs" muted>{windowed ? tr('privacy.onlyWindow').replace('{start}', fmt12(r.windowStart)).replace('{end}', fmt12(r.windowEnd)) : tr(`privacy.anytime.${verb}`)}</Txt>
                  </View>
                  <IconButton name={windowed ? 'time' : 'time-outline'} color={windowed ? accent : t.colors.textFaint} onPress={() => setEditing(r)} />
                  <IconButton name="close-circle" color={t.colors.textFaint} onPress={() => removePerson(r.userId)} />
                </Row>
              )
            })}
          </Card>
        )}
        <Txt faint size="xs" style={{ textAlign: 'center', paddingHorizontal: 16 }}>{tr(`privacy.channelFooter.${verb}`)}</Txt>
      </ScrollView>
      <ContactPicker visible={picker} exclude={selected.map((r) => r.userId)} onClose={() => setPicker(false)} onPick={addPerson} />
      <WindowEditor rule={editing} verb={verb} name={editing ? nameOf(editing.userId) : ''} onClose={() => setEditing(null)} onSave={setWindow} />
    </Screen>
  )
}

function WindowEditor({ rule, verb, name, onClose, onSave }:
  { rule: PersonRuleView | null; verb: Verb; name: string; onClose: () => void; onSave: (userId: string, start: string | null, end: string | null) => void }) {
  const t = useTheme()
  const tr = useT()
  const [on, setOn] = useState(false)
  const [start, setStart] = useState('18:00')
  const [end, setEnd] = useState('21:00')

  return (
    <Modal visible={!!rule} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}
      onShow={() => { setOn(!!rule?.windowStart && !!rule?.windowEnd); setStart(toHHmm(rule?.windowStart) ?? '18:00'); setEnd(toHHmm(rule?.windowEnd) ?? '21:00') }}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}>
          <Txt size="xl" weight="800" style={{ flex: 1 }}>{tr('privacy.timeWindow')}</Txt>
          <IconButton name="close" onPress={onClose} />
        </Row>
        <Txt muted>{tr(`privacy.windowIntro.${verb}`).replace('{name}', name || tr('privacy.thisPerson'))}</Txt>

        <Pressable onPress={() => setOn((v) => !v)} style={{ marginTop: t.spacing.lg }}>
          <Row>
            <View style={{ flex: 1 }}>
              <Txt weight="600">{tr('privacy.onlySetHours')}</Txt>
              <Txt size="sm" muted>{on ? tr('privacy.restrictedBelow') : tr(`privacy.anytime.${verb}`)}</Txt>
            </View>
            <Ionicons name={on ? 'toggle' : 'toggle-outline'} size={34} color={on ? FEATURE.chats : t.colors.textFaint} />
          </Row>
        </Pressable>

        {on && (
          <Card style={{ marginTop: t.spacing.md, gap: t.spacing.md }}>
            <Row><Txt style={{ flex: 1 }}>{tr('privacy.from')}</Txt><TimeField value={start} onChange={setStart} /></Row>
            <Divider />
            <Row><Txt style={{ flex: 1 }}>{tr('privacy.to')}</Txt><TimeField value={end} onChange={setEnd} /></Row>
            <Txt faint size="xs">{tr('privacy.crossesMidnight')}</Txt>
          </Card>
        )}

        <Button title={tr('common.save')} variant="gradient" style={{ marginTop: t.spacing.xl }}
          onPress={() => rule && onSave(rule.userId, on ? start : null, on ? end : null)} />
      </Screen>
    </Modal>
  )
}

export function ContactPicker({ visible, exclude, onClose, onPick }: { visible: boolean; exclude: string[]; onClose: () => void; onPick: (userId: string) => void }) {
  const t = useTheme()
  const tr = useT()
  const { contacts } = useContacts()
  // 18 Dec (crash report): the list is fixed while the sheet is open or closing - rows disappearing under a closing
  // Modal crashed Android's renderer ("The specified child already has a parent"). It refreshes on the next open.
  // 29 Dec (crash reports 1.1.29, Quiet hours & DND, 18:33 / 18:34): that list was still emptied on the FIRST closing
  // frame (the frozen copy was reset when `visible` turned false), i.e. exactly while the sheet slid away. It now stays as it was until
  // the next open, and is taken fresh when the sheet opens again.
  const [list, setList] = useState<typeof contacts>([])
  const [shownFor, setShownFor] = useState(false)
  if (visible !== shownFor) { setShownFor(visible); if (visible) setList(contacts.filter((c) => !exclude.includes(c.userId))) }
  const picked = useRef(false)
  useEffect(() => { if (visible) picked.current = false }, [visible])
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <Screen>
        <Header title={tr('privacy.choosePeople')} onBack={onClose} />
        <FlatList
          data={list}
          keyExtractor={(c) => c.userId}
          renderItem={({ item }) => (
            <Pressable onPress={() => { if (picked.current) return; picked.current = true; onPick(item.userId) }} style={{ paddingHorizontal: t.spacing.lg }}>
              <Row style={{ paddingVertical: 10 }}>
                <PeerAvatar name={item.alias || item.displayName} id={item.userId} size={44} />
                <Txt weight="600" style={{ flex: 1 }}>{item.alias || item.displayName}</Txt>
                <Ionicons name="add-circle-outline" size={24} color={t.colors.primary} />
              </Row>
            </Pressable>
          )}
        />
      </Screen>
    </Modal>
  )
}


/**
 * 29 Dec (crash reports 1.1.29, Quiet hours & DND): wait for the picker sheet to finish sliding away before anything on
 * the screen behind it changes (a new person row appearing under a closing Modal is the move Android's renderer
 * crashed on). The slide animation is about 300 ms.
 */
export function afterSheetClosed(ms = 450): Promise<void> {
  return new Promise((ok) => setTimeout(ok, ms))
}
