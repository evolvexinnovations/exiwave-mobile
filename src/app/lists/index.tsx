import { useEffect, useState } from 'react'
import { useR5T } from '../../core/i18n/extra/r1205'
import { remindersFor, type ReminderFilter } from '../../features/reminders/reminderFilter'
import { errorMessage } from '../../shared/errors'
import { View, ScrollView, Pressable, Alert, Platform } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import DateTimePicker from '@react-native-community/datetimepicker'
import { useRouter, useLocalSearchParams } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Button, Empty, Field, IconButton } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { listsApi, remindersApi } from '../../modules/lists'
import { useT, useLocale } from '../../core/i18n'
import { useExiT, type ExiKey } from '../../core/i18n/extra/exi'
import { dateTimeLabel } from '../../shared/time'
import { syncLocalAlarm, syncLocalAlarms, cancelLocalAlarm } from '../../features/exi/alarms'
import type { ReminderView, ReminderKind, ReminderRecurrence } from '../../modules/types'

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const RECURRENCES: { value: ReminderRecurrence; key: ExiKey }[] = [
  { value: 'NONE', key: 'exi.rec.once' }, { value: 'DAILY', key: 'exi.rec.daily' }, { value: 'WEEKDAYS', key: 'exi.rec.weekdays' },
  { value: 'WEEKLY', key: 'exi.rec.weekly' }, { value: 'MONTHLY', key: 'exi.rec.monthly' }, { value: 'YEARLY', key: 'exi.rec.yearly' }
]

export default function Lists() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const x = useExiT()
  const params = useLocalSearchParams<{ tab?: string; reminder?: string }>()
  const [tab, setTab] = useState<'lists' | 'reminders'>(params.tab === 'reminders' ? 'reminders' : 'lists')
  const [newList, setNewList] = useState('')
  const [editor, setEditor] = useState<{ open: boolean; reminder: ReminderView | null }>({ open: false, reminder: null })
  const lists = useQuery({ queryKey: ['lists'], queryFn: async () => (await listsApi.mine(0, 100)).items })
  const reminders = useQuery({ queryKey: ['reminders'], queryFn: async () => (await remindersApi.list('SCHEDULED', 0, 100)).items })
  // 5 Dec (owner mockup): All · Upcoming · Completed. Completed (rung / done) is its own query, so nothing that
  // schedules alarms from ['reminders'] ever sees a finished one.
  const [remFilter, setRemFilter] = useState<ReminderFilter>('all')
  const done = useQuery({ queryKey: ['reminders', 'FIRED'], queryFn: async () => (await remindersApi.list('FIRED', 0, 100)).items, enabled: tab === 'reminders' && remFilter !== 'upcoming' })
  const shownReminders = remindersFor(remFilter, reminders.data ?? [], done.data ?? [])
  const r5 = useR5T()
  // Keep the phone's exact alarms in step with the server's list (Exi alarms ring locally).
  useEffect(() => { if (reminders.data) void syncLocalAlarms(reminders.data) }, [reminders.data])
  // Opened from an Exi card / alarm notification (/lists?tab=reminders&reminder=<id>): jump to that reminder.
  const [handledParam, setHandledParam] = useState<string | null>(null)
  useEffect(() => {
    if (!params.reminder || params.reminder === handledParam || !reminders.data) return
    const id = params.reminder, list = reminders.data
    const timer = setTimeout(() => {
      setHandledParam(id)
      setTab('reminders')
      const r = list.find((it) => it.id === id)
      if (r) setEditor({ open: true, reminder: r })
      else remindersApi.get(id).then((got) => setEditor({ open: true, reminder: got })).catch(() => {})
    }, 0)
    return () => clearTimeout(timer)
  }, [params.reminder, reminders.data, handledParam])

  async function createList() {
    if (!newList.trim()) return
    try { await listsApi.create(newList.trim()); setNewList(''); qc.invalidateQueries({ queryKey: ['lists'] }) } catch (e) { Alert.alert(tr('common.error'), errorMessage(e, tr('common.tryAgainLater'))) }
  }

  return (
    <Screen>
      <Header title={tr('more.lists')} onBack={() => router.back()} />
      <Row style={{ marginHorizontal: t.spacing.lg, backgroundColor: t.colors.surface, borderRadius: t.radius.md, padding: 4 }}>
        {(['lists', 'reminders'] as const).map((x) => (
          <Pressable key={x} onPress={() => setTab(x)} style={{ flex: 1, height: 38, borderRadius: 9, backgroundColor: tab === x ? FEATURE.calls : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
            <Txt weight="700" color={tab === x ? '#fff' : t.colors.textMuted}>{x === 'lists' ? tr('lists.shopping') : tr('lists.reminders')}</Txt>
          </Pressable>
        ))}
      </Row>

      {tab === 'lists' ? (
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }} keyboardShouldPersistTaps="handled">
          <Row gap={8}>
            <View style={{ flex: 1 }}><Field value={newList} onChangeText={setNewList} placeholder={tr('lists.newName')} onSubmitEditing={createList} /></View>
            <IconButton name="add-circle" size={40} color={FEATURE.calls} onPress={createList} />
          </Row>
          {(lists.data ?? []).map((l) => (
            <Card key={l.id} onPress={() => router.push({ pathname: '/lists/[id]', params: { id: l.id } })}>
              <Row>
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: FEATURE.calls, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="cart" size={20} color="#fff" /></View>
                <View style={{ flex: 1 }}>
                  <Txt weight="700">{l.name}</Txt>
                  <Txt size="sm" muted>{tr('lists.remaining').replace('{open}', String(l.openCount)).replace('{total}', String(l.itemCount))}{l.canEdit ? '' : ` · ${tr('lists.sharedWithYou')}`}</Txt>
                </View>
                <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
              </Row>
            </Card>
          ))}
          {(lists.data?.length ?? 0) === 0 && <View style={{ height: 240 }}><Empty icon="list-outline" title={tr('lists.empty.title')} message={tr('lists.empty.hint')} /></View>}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }} keyboardShouldPersistTaps="handled">
          <Button title={tr('lists.newReminder')} icon="add" variant="gradient" onPress={() => setEditor({ open: true, reminder: null })} />
          <Row gap={8}>
            {(['all', 'upcoming', 'completed'] as ReminderFilter[]).map((f) => (
              <Pressable key={f} onPress={() => setRemFilter(f)} accessibilityRole="tab" accessibilityState={{ selected: remFilter === f }}
                style={{ paddingHorizontal: 16, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: remFilter === f ? FEATURE.calls : t.colors.surface, borderWidth: 1, borderColor: remFilter === f ? FEATURE.calls : t.colors.border }}>
                <Txt size="sm" weight="700" color={remFilter === f ? '#fff' : t.colors.textMuted}>{r5(f === 'all' ? 'r5.rem.all' : f === 'upcoming' ? 'r5.rem.upcoming' : 'r5.rem.completed')}</Txt>
              </Pressable>
            ))}
          </Row>
          {shownReminders.map((r) => {
            const finished = r.state === 'FIRED'
            const alarm = r.kind === 'ALARM'
            const rec = RECURRENCES.find((it) => it.value === (r.recurrence ?? 'NONE'))
            return (
              <Card key={r.id} onPress={() => setEditor({ open: true, reminder: r })}>
                <Row>
                  <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: alarm ? FEATURE.share : FEATURE.circles, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={alarm ? 'alarm' : 'notifications'} size={20} color="#fff" /></View>
                  <View style={{ flex: 1 }}>
                    <Row gap={6} style={{ flexWrap: 'wrap' }}>
                      <Txt weight="700" style={{ flexShrink: 1 }}>{r.label}</Txt>
                      {alarm && <View style={{ backgroundColor: FEATURE.share, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 }}><Txt size="xs" weight="700" color="#fff">{x('exi.card.exactAlarm')}</Txt></View>}
                    </Row>
                    <Txt size="sm" muted>{dateTimeLabel(r.at || r.dueAt)}{rec && rec.value !== 'NONE' ? ` · ${x(rec.key)}` : ''}{finished ? ` · ${r5('r5.rem.done')}` : ''}</Txt>
                  </View>
                  {finished ? <Ionicons name="checkmark-circle" size={22} color={FEATURE.calls} /> : <IconButton name="close-circle" color={t.colors.textFaint} onPress={() => Alert.alert(tr('lists.cancelReminderQ'), r.label, [{ text: tr('lists.keep'), style: 'cancel' }, { text: tr('lists.cancelReminder'), style: 'destructive', onPress: async () => { await remindersApi.cancel(r.id); await cancelLocalAlarm(r.id); qc.invalidateQueries({ queryKey: ['reminders'] }) } }])} />}
                </Row>
              </Card>
            )
          })}
          {shownReminders.length === 0 && <View style={{ height: 240 }}><Empty icon="alarm-outline" title={tr('lists.noReminders')} message={tr('lists.noRemindersHint')} /></View>}
        </ScrollView>
      )}
      <ReminderEditor key={editor.reminder?.id ?? 'new'} visible={editor.open} reminder={editor.reminder} onClose={() => setEditor((e) => ({ ...e, open: false }))} onSaved={() => { setEditor((e) => ({ ...e, open: false })); qc.invalidateQueries({ queryKey: ['reminders'] }) }} />
    </Screen>
  )
}

/** Create or edit a reminder / alarm: label, date + time, Reminder vs Alarm (rings on the phone), recurrence. */
function ReminderEditor({ visible, reminder, onClose, onSaved }: { visible: boolean; reminder: ReminderView | null; onClose: () => void; onSaved: () => void }) {
  const t = useTheme()
  const tr = useT()
  const x = useExiT()
  const locale = useLocale()
  const [label, setLabel] = useState(reminder?.label ?? '')
  const [when, setWhen] = useState<Date>(() => {
    if (reminder) return new Date(reminder.at || reminder.dueAt)
    const d = new Date(); d.setHours(18, 0, 0, 0); if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1); return d
  })
  const [kind, setKind] = useState<ReminderKind>(reminder?.kind === 'ALARM' ? 'ALARM' : 'REMINDER')
  const [recurrence, setRecurrence] = useState<ReminderRecurrence>(reminder?.recurrence ?? 'NONE')
  const [picker, setPicker] = useState<'date' | 'time' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const title = kind === 'ALARM' ? (reminder ? x('exi.rem.editAlarm') : x('exi.rem.newAlarm')) : (reminder ? x('exi.rem.editReminder') : tr('lists.newReminder'))
  async function save() {
    setBusy(true); setError(null)
    try {
      const due = new Date(when); due.setSeconds(0, 0)
      if (recurrence === 'NONE' && due.getTime() < Date.now()) { setError(x('exi.rem.inPast')); setBusy(false); return }
      const saved = reminder
        ? await remindersApi.update(reminder.id, { label: label.trim(), dueAt: due.toISOString(), timezone: TZ, kind, recurrence })
        : await remindersApi.create({ label: label.trim(), dueAt: due.toISOString(), timezone: TZ, kind, recurrence })
      await syncLocalAlarm({ ...saved, kind: saved.kind ?? kind, at: saved.at ?? due.toISOString() })
      onSaved()
    } catch { setError(x('exi.rem.saveFailed')) } finally { setBusy(false) }
  }
  const dateLabel = when.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
  const timeLabel = when.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}><Txt size="xl" weight="800" style={{ flex: 1 }}>{title}</Txt><IconButton name="close" onPress={onClose} /></Row>
        <ScrollView contentContainerStyle={{ gap: t.spacing.md, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Row style={{ backgroundColor: t.colors.surface, borderRadius: t.radius.md, padding: 4 }}>
            {(['REMINDER', 'ALARM'] as ReminderKind[]).map((k) => (
              <Pressable key={k} onPress={() => setKind(k)} style={{ flex: 1, height: 38, borderRadius: 9, backgroundColor: kind === k ? (k === 'ALARM' ? FEATURE.share : FEATURE.circles) : 'transparent', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}>
                <Ionicons name={k === 'ALARM' ? 'alarm' : 'notifications'} size={16} color={kind === k ? '#fff' : t.colors.textMuted} />
                <Txt weight="700" color={kind === k ? '#fff' : t.colors.textMuted}>{x(k === 'ALARM' ? 'exi.rem.alarm' : 'exi.rem.reminder')}</Txt>
              </Pressable>
            ))}
          </Row>
          <Txt size="xs" muted>{x(kind === 'ALARM' ? 'exi.rem.alarmHint' : 'exi.rem.reminderHint')}</Txt>
          <Field label={kind === 'ALARM' ? x('exi.rem.alarmLabel') : tr('lists.remindMeTo')} value={label} onChangeText={setLabel} placeholder={kind === 'ALARM' ? x('exi.rem.alarmPlaceholder') : tr('lists.reminderPlaceholder')} autoFocus={!reminder} />
          <Row>
            <Txt weight="600" style={{ flex: 1 }}>{x('exi.rem.when')}</Txt>
            <Pressable onPress={() => setPicker('date')} style={{ paddingHorizontal: 14, height: 38, borderRadius: 10, backgroundColor: t.colors.surfaceAlt, justifyContent: 'center' }}><Txt weight="600">{dateLabel}</Txt></Pressable>
            <Pressable onPress={() => setPicker('time')} style={{ paddingHorizontal: 14, height: 38, borderRadius: 10, backgroundColor: t.colors.surfaceAlt, justifyContent: 'center' }}><Txt weight="600">{timeLabel}</Txt></Pressable>
          </Row>
          {picker && (
            <DateTimePicker value={when} mode={picker} is24Hour={false} display={Platform.OS === 'ios' ? 'spinner' : 'default'} minimumDate={picker === 'date' ? new Date() : undefined}
              onChange={(_, d) => { setPicker(Platform.OS === 'ios' ? picker : null); if (d) setWhen(d) }} />
          )}
          <Txt weight="600">{x('exi.rem.repeat')}</Txt>
          <Row gap={8} style={{ flexWrap: 'wrap' }}>
            {RECURRENCES.map((r) => (
              <Pressable key={r.value} onPress={() => setRecurrence(r.value)} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: recurrence === r.value ? FEATURE.circles : t.colors.surface, borderWidth: 0.5, borderColor: recurrence === r.value ? FEATURE.circles : t.colors.border, justifyContent: 'center' }}>
                <Txt size="sm" weight="600" color={recurrence === r.value ? '#fff' : t.colors.textMuted}>{x(r.key)}</Txt>
              </Pressable>
            ))}
          </Row>
          {error && <Txt size="sm" color={t.colors.danger}>{error}</Txt>}
          <Button title={reminder ? x('exi.rem.save') : (kind === 'ALARM' ? x('exi.rem.setAlarm') : tr('lists.setReminder'))} variant="gradient" onPress={save} loading={busy} disabled={label.trim().length < 1} />
        </ScrollView>
      </Screen>
    </Modal>
  )
}
