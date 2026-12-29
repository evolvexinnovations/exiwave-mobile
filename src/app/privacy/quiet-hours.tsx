/* eslint-disable react-hooks/set-state-in-effect -- these screens hydrate editable form state from the loaded policy */
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useEffect, useRef, useState } from 'react'
import { View, ScrollView, Switch, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Button, Divider, IconButton, SettingTile } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { TimeField } from '../../features/privacy/TimePicker'
import { ContactPicker, afterSheetClosed } from './[channel]'
import { privacyApi } from '../../modules/privacy'
import type { PolicyView } from '../../modules/types'
import { useContacts } from '../../hooks/useMe'
import { useT } from '../../core/i18n'
import { errorMessage, ApiError } from '../../shared/errors'

export default function QuietHours() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const { data: p } = useQuery({ queryKey: ['policy'], queryFn: privacyApi.policy })
  const { nameOf } = useContacts()
  // 24 Dec: start from the saved policy when it is already loaded, so nothing changes right after the screen opens.
  const [quiet, setQuiet] = useState(() => p?.quietHoursEnabled ?? false)
  const [start, setStart] = useState(() => p?.quietStart?.slice(0, 5) ?? '22:00')
  const [end, setEnd] = useState(() => p?.quietEnd?.slice(0, 5) ?? '07:00')
  const [dnd, setDnd] = useState(() => p?.dndEnabled ?? false)
  const [saving, setSaving] = useState(false)
  const [picker, setPicker] = useState(false)
  // 8 Dec (owner): "fix entire privacy & control" - same bug as Time Rules: adding/removing an
  // exception on this screen calls invalidateQueries(['policy']), which refetches `p` and re-ran this
  // effect, silently overwriting the Quiet hours switch and times with the still-unsaved server value
  // mid-edit. Hydrate from the server once, not on every refetch.
  const hydrated = useRef(!!p)
  useEffect(() => {
    if (!p || hydrated.current) return
    hydrated.current = true
    setQuiet(p.quietHoursEnabled); setDnd(p.dndEnabled)
    if (p.quietStart) setStart(p.quietStart.slice(0, 5))
    if (p.quietEnd) setEnd(p.quietEnd.slice(0, 5))
  }, [p])

  const exceptions = [...new Set((p?.people ?? []).filter((r) => r.allow && r.bypassQuietHours).map((r) => r.userId))]

  async function save(versionOverride?: number) {
    if (!p) return
    setSaving(true)
    let done = false
    try {
      await privacyApi.update({ quietHoursEnabled: quiet, quietStart: start, quietEnd: end, dndEnabled: dnd, expectedVersion: versionOverride ?? p.version })
      // 29 Dec (crash reports 1.1.29): this screen used to go back and THEN change itself (saving → false in `finally`,
      // the policy refetch re-rendering it) while it was being taken off screen. Now it settles first, goes back on the
      // next frame, and the refetch runs after that.
      done = true
      setSaving(false)
      requestAnimationFrame(() => { router.back(); void qc.invalidateQueries({ queryKey: ['policy'] }) })
    } catch (e) {
      // 8 Dec (owner): same "changed on another device" false alarm as Time Rules, from this same
      // device's own stale policy version - refetch and retry once, using the version the refetch
      // actually returned (the `p` in this closure is still the old value).
      if (e instanceof ApiError && e.kind === 'CONFLICT' && versionOverride === undefined) {
        setSaving(false)
        await qc.invalidateQueries({ queryKey: ['policy'] })
        const fresh = await qc.fetchQuery<PolicyView>({ queryKey: ['policy'], queryFn: privacyApi.policy })
        void save(fresh.version)
        return
      }
      Alert.alert(tr('common.error'), errorMessage(e))
    } finally { if (!done) setSaving(false) }
  }
  // 17 Dec (TC25/TC26): guarded — a refused change says so instead of becoming an unhandled error.
  async function addException(userId: string) {
    setPicker(false) // 18 Dec crash report: close first, then save (see ContactPicker)
    await afterSheetClosed() // 29 Dec: and let the sheet finish closing before the list behind it changes
    try { for (const channel of ['CALL', 'MESSAGE'] as const) await privacyApi.setPerson(userId, { channel, allow: true, bypassSchedule: true, bypassQuietHours: true }) }
    catch (e) { Alert.alert(tr('common.error'), errorMessage(e)) }
    void qc.invalidateQueries({ queryKey: ['policy'] })
  }
  async function removeException(userId: string) {
    try { for (const channel of ['CALL', 'MESSAGE'] as const) await privacyApi.removePerson(userId, channel) }
    catch (e) { Alert.alert(tr('common.error'), errorMessage(e)) }
    void qc.invalidateQueries({ queryKey: ['policy'] })
  }

  return (
    <Screen>
      <Header title={tr('quiet.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Card>
          <Row>
            <SettingTile icon="moon" size={38} iconSize={19} />
            <View style={{ flex: 1 }}>
              <Txt weight="700">{tr('quiet.enable')}</Txt>
              <Txt size="sm" muted>{tr('quiet.enableHint')}</Txt>
            </View>
            <Switch accessibilityLabel={tr('quiet.enable')} value={quiet} onValueChange={setQuiet} trackColor={{ true: FEATURE.circles }} />
          </Row>
          {/* 21 Dec (tester row 20: turning Quiet hours on still crashed): the start/end rows were hidden with
              display:none and shown on the switch — the only display toggle in the app, and the step that crashed.
              They are now always on screen; when Quiet hours is off they are just faded and can't be tapped
              (a plain style change, nothing is added, removed or re-laid out).
              24 Dec (still crashing on 1.1.24 when Quiet hours was turned on, and on Save): at opacity 1 this view had
              nothing else that keeps it, so the new renderer flattened it away and moved the time rows up one level —
              the same move that crashed the Save button on 23 Dec. collapsable={false} keeps it a real view always. */}
          <View collapsable={false} style={{ marginTop: 12, gap: 8, opacity: quiet ? 1 : 0.4 }} pointerEvents={quiet ? 'auto' : 'none'}>
            <Divider />
            <Row style={{ marginTop: 8 }}><Txt weight="600" style={{ flex: 1 }}>{tr('time.start')}</Txt><TimeField value={start} onChange={setStart} /></Row>
            <Row><Txt weight="600" style={{ flex: 1 }}>{tr('time.end')}</Txt><TimeField value={end} onChange={setEnd} /></Row>
          </View>
        </Card>

        <Card>
          <Row>
            <SettingTile icon="notifications-off" size={38} iconSize={19} />
            <View style={{ flex: 1 }}>
              <Txt weight="700">{tr('quiet.dnd')}</Txt>
              <Txt size="sm" muted>{tr('quiet.dndHint')}</Txt>
            </View>
            <Switch accessibilityLabel={tr('quiet.dnd')} value={dnd} onValueChange={setDnd} trackColor={{ true: t.colors.danger }} />
          </Row>
        </Card>

        <Card>
          <Row style={{ marginBottom: 8 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="700">{tr('quiet.exceptions')} ({exceptions.length})</Txt>
              <Txt size="sm" muted>{tr('quiet.exceptionsHint')}</Txt>
            </View>
            <Button title={tr('common.add')} icon="add" color={FEATURE.circles} style={{ height: 34, paddingHorizontal: 14 }} onPress={() => setPicker(true)} />
          </Row>
          {/* 29 Dec (crash in Quiet hours & DND): the people are inside their own always-present list view, so adding or
              removing one never inserts views next to the header row of the card. */}
          <View collapsable={false}>
            {exceptions.map((id) => (
              <Row key={id} style={{ paddingVertical: 8 }}>
                <PeerAvatar name={nameOf(id)} id={id} size={40} />
                <Txt weight="600" style={{ flex: 1 }}>{nameOf(id)}</Txt>
                <IconButton name="close-circle" color={t.colors.textFaint} onPress={() => removeException(id)} />
              </Row>
            ))}
          </View>
        </Card>

        <Button title={tr('common.save')} variant="gradient" onPress={() => void save()} loading={saving} />
      </ScrollView>
      <ContactPicker visible={picker} exclude={exceptions} onClose={() => setPicker(false)} onPick={addException} />
    </Screen>
  )
}
