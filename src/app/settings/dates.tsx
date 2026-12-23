import { useEffect, useState } from 'react'
import { View, ScrollView, Pressable, Alert, Platform, Switch } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import DateTimePicker from '@react-native-community/datetimepicker'
import { useRouter, useLocalSearchParams } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Button, Empty, Field, IconButton } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { assistantApi, type ImportantDateBody } from '../../modules/assistant'
import { useExiT, type ExiKey } from '../../core/i18n/extra/exi'
import { useLocale } from '../../core/i18n'
import { errorMessage } from '../../shared/errors'
import type { ImportantDateView } from '../../modules/types'

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const MONTHS: ExiKey[] = ['exi.m1', 'exi.m2', 'exi.m3', 'exi.m4', 'exi.m5', 'exi.m6', 'exi.m7', 'exi.m8', 'exi.m9', 'exi.m10', 'exi.m11', 'exi.m12']
const OFFSETS = [0, 1, 2, 3, 7, 14, 30]

/**
 * Birthdays & important dates Exi tracks (GET/POST/PUT/DELETE /assistant/dates). Each date is backed
 * by yearly 09:00 reminders for the chosen "days before" offsets — the server rebuilds them on save.
 */
export default function ImportantDates() {
  const t = useTheme()
  const x = useExiT()
  const router = useRouter()
  const qc = useQueryClient()
  const params = useLocalSearchParams<{ edit?: string; add?: string }>()
  const dates = useQuery({ queryKey: ['exi', 'dates'], queryFn: assistantApi.dates.list, retry: false })
  const [editor, setEditor] = useState<{ open: boolean; date: ImportantDateView | null }>({ open: false, date: null })
  const [handled, setHandled] = useState<string | null>(null)
  useEffect(() => {
    const add = params.add === '1' && handled !== 'add'
    const edit = params.edit && params.edit !== handled && dates.data ? dates.data.find((it) => it.id === params.edit) : undefined
    if (!add && !edit) return
    const timer = setTimeout(() => {
      if (add) { setHandled('add'); setEditor({ open: true, date: null }) }
      else if (edit) { setHandled(edit.id); setEditor({ open: true, date: edit }) }
    }, 0)
    return () => clearTimeout(timer)
  }, [params.edit, params.add, dates.data, handled])
  function remove(d: ImportantDateView) {
    Alert.alert(x('exi.card.deleteDateQ'), d.label, [{ text: x('exi.card.keep'), style: 'cancel' }, { text: x('exi.card.delete'), style: 'destructive', onPress: async () => {
      try { await assistantApi.dates.remove(d.id); qc.invalidateQueries({ queryKey: ['exi', 'dates'] }); qc.invalidateQueries({ queryKey: ['reminders'] }) }
      catch (e) { Alert.alert(x('exi.dates.title'), errorMessage(e)) }
    } }])
  }
  return (
    <Screen>
      <Header title={x('exi.dates.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Txt size="sm" muted>{x('exi.dates.hint')}</Txt>
        <Button title={x('exi.dates.add')} icon="add" variant="gradient" onPress={() => setEditor({ open: true, date: null })} />
        {dates.isError && <Card><Txt size="sm" color={t.colors.danger}>{x('exi.dates.unavailable')}</Txt></Card>}
        {(dates.data ?? []).map((d) => {
          const offs = d.remindDaysBefore ?? []
          const reminds = offs.length === 0 ? x('exi.card.noReminder') : offs.map((n) => (n === 0 ? x('exi.card.onTheDay') : x('exi.card.daysBefore').replace('{n}', String(n)))).join(', ')
          return (
            <Card key={d.id} onPress={() => setEditor({ open: true, date: d })}>
              <Row>
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: FEATURE.share, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="gift" size={20} color="#fff" /></View>
                <View style={{ flex: 1 }}>
                  <Txt weight="700">{d.label}</Txt>
                  <Txt size="sm" muted>{x(MONTHS[Math.max(0, Math.min(11, d.month - 1))])} {d.day}{d.year ? `, ${d.year}` : ''}{d.nextOccurrence ? ` · ${x('exi.dates.next')} ${d.nextOccurrence}` : ''}</Txt>
                  <Txt size="xs" faint>{x('exi.card.reminds')}: {reminds}</Txt>
                </View>
                <IconButton name="close-circle" color={t.colors.textFaint} onPress={() => remove(d)} />
              </Row>
            </Card>
          )
        })}
        {!dates.isError && (dates.data?.length ?? 0) === 0 && <View style={{ height: 240 }}><Empty icon="gift-outline" title={x('exi.dates.empty')} message={x('exi.dates.emptyHint')} /></View>}
        <Txt size="xs" faint style={{ textAlign: 'center' }}>{x('exi.dates.tip')}</Txt>
      </ScrollView>
      <DateEditor key={editor.date?.id ?? 'new'} visible={editor.open} date={editor.date} onClose={() => setEditor((e) => ({ ...e, open: false }))} onSaved={() => { setEditor((e) => ({ ...e, open: false })); qc.invalidateQueries({ queryKey: ['exi', 'dates'] }); qc.invalidateQueries({ queryKey: ['reminders'] }) }} />
    </Screen>
  )
}

function DateEditor({ visible, date, onClose, onSaved }: { visible: boolean; date: ImportantDateView | null; onClose: () => void; onSaved: () => void }) {
  const t = useTheme()
  const x = useExiT()
  const locale = useLocale()
  const [label, setLabel] = useState(date?.label ?? '')
  const [relation, setRelation] = useState(date?.relation ?? '')
  const [withYear, setWithYear] = useState(!!date?.year)
  const [when, setWhen] = useState<Date>(() => { const d = new Date(); d.setFullYear(date?.year ?? d.getFullYear(), (date?.month ?? d.getMonth() + 1) - 1, date?.day ?? d.getDate()); return d })
  const [offsets, setOffsets] = useState<number[]>(date?.remindDaysBefore ?? [0])
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  function toggle(n: number) { setOffsets((o) => (o.includes(n) ? o.filter((v) => v !== n) : [...o, n].sort((a, b) => a - b).slice(0, 5))) }
  async function save() {
    setBusy(true); setError(null)
    try {
      const body: ImportantDateBody = { label: label.trim(), relation: relation.trim() || null, month: when.getMonth() + 1, day: when.getDate(), year: withYear ? when.getFullYear() : null, remindDaysBefore: offsets, timezone: TZ }
      if (date) await assistantApi.dates.update(date.id, body); else await assistantApi.dates.create(body)
      onSaved()
    } catch (e) { setError(errorMessage(e) || x('exi.rem.saveFailed')) } finally { setBusy(false) }
  }
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}><Txt size="xl" weight="800" style={{ flex: 1 }}>{x(date ? 'exi.dates.edit' : 'exi.dates.add')}</Txt><IconButton name="close" onPress={onClose} /></Row>
        <ScrollView contentContainerStyle={{ gap: t.spacing.md, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Field label={x('exi.dates.label')} value={label} onChangeText={setLabel} placeholder={x('exi.dates.labelPlaceholder')} autoFocus={!date} />
          <Field label={x('exi.dates.relation')} value={relation} onChangeText={setRelation} placeholder={x('exi.dates.relationPlaceholder')} />
          <Row>
            <Txt weight="600" style={{ flex: 1 }}>{x('exi.dates.date')}</Txt>
            <Pressable onPress={() => setShow(true)} style={{ paddingHorizontal: 14, height: 38, borderRadius: 10, backgroundColor: t.colors.surfaceAlt, justifyContent: 'center' }}>
              <Txt weight="600">{when.toLocaleDateString(locale, withYear ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long' })}</Txt>
            </Pressable>
          </Row>
          {show && <DateTimePicker value={when} mode="date" display={Platform.OS === 'ios' ? 'spinner' : 'default'} onChange={(_, d) => { setShow(Platform.OS === 'ios'); if (d) setWhen(d) }} />}
          <Row><Txt weight="600" style={{ flex: 1 }}>{x('exi.dates.withYear')}</Txt><Switch accessibilityLabel={x('exi.dates.withYear')} value={withYear} onValueChange={setWithYear} trackColor={{ true: FEATURE.share }} /></Row>
          <Txt weight="600">{x('exi.dates.remindMe')}</Txt>
          <Row gap={8} style={{ flexWrap: 'wrap' }}>
            {OFFSETS.map((n) => {
              const on = offsets.includes(n)
              return (
                <Pressable key={n} onPress={() => toggle(n)} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: on ? FEATURE.share : t.colors.surface, borderWidth: 0.5, borderColor: on ? FEATURE.share : t.colors.border, justifyContent: 'center' }}>
                  <Txt size="sm" weight="600" color={on ? '#fff' : t.colors.textMuted}>{n === 0 ? x('exi.card.onTheDay') : x('exi.card.daysBefore').replace('{n}', String(n))}</Txt>
                </Pressable>
              )
            })}
          </Row>
          <Txt size="xs" faint>{x('exi.dates.remindHint')}</Txt>
          {error && <Txt size="sm" color={t.colors.danger}>{error}</Txt>}
          <Button title={x('exi.rem.save')} variant="gradient" onPress={save} loading={busy} disabled={label.trim().length < 1} />
        </ScrollView>
      </Screen>
    </Modal>
  )
}
