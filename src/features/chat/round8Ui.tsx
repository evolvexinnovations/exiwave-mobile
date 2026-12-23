import { useEffect, useRef, useState } from 'react'
import { useLkT } from '../../core/i18n/extra/look1221'
import { View, Modal, Pressable, ScrollView, Switch, Alert, ActivityIndicator, Platform, TextInput } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker'
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera'
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video'
import { setAudioModeAsync } from 'expo-audio'
import { useRouter } from 'expo-router'
import * as Crypto from 'expo-crypto'
import { Txt, Row, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useLocale } from '../../core/i18n'
import { useR8T, type R8Key } from '../../core/i18n/extra/round8chat'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { errorMessage } from '../../shared/errors'
import { callLinksApi } from '../../modules/round5'
import { callLinkUrl } from '../calls/callLinks'
import { summarizeApi } from '../../modules/round8'
import { useMessageStore, type ChatMessage } from './messageStore'
import { useTransferMedia, formatDuration, MAX_ATTACHMENT_BYTES } from './attachments'
import { NOTE_QUALITY, estimateBytes, maxDurationFor, sizeState, formatSize, formatClock, reviewActions, COMPRESS, type NoteQuality } from './videoNoteModel'
import { useC30T } from '../../core/i18n/extra/chat1130'
import { prepareVideoSound } from '../media/videoSound'
import { ExiWake } from '../../../modules/exi-wake'
import { ExiCalls } from '../../../modules/exi-calls'
import { File } from 'expo-file-system'
import { useRound8Store, remindersFor } from './round8Store'
import { cancelMessageReminder } from './messageReminders'
import { validateEventDraft, rsvpSummary, myRsvp, eventIsOver, RSVP_RESPONSES, type EventBody, type RsvpResponse, type EventDraftError } from './events'
import { useCallStore } from '../../core/calls/callStore'
import { withSystemDialog } from '../security/systemDialogs'
import { buildSummaryInput, summaryLang, reminderPresets, combineDateTime, validReminderTime, VIDEO_NOTE_MAX_SECONDS, type ReminderPreset } from './round8Model'
import { isTimerSystem } from './r1123Model'
import { TimerSystemLine } from './r1123Ui'

// Impure reads live outside the components (React Compiler: no Date.now() during render).
const nowMs = () => Date.now()
const nowDate = () => new Date()
function nextFullHour(): Date { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return d }
/** The player is a native object, not React state: change it outside the component. */
function setNote(p: VideoPlayer, on: { muted: boolean; loop: boolean; restart?: boolean }) {
  try { p.muted = on.muted; p.loop = on.loop; if (on.restart) p.currentTime = 0; p.play() } catch { /* released */ }
}

export function Sheet({ children, onClose, tall }: { children: React.ReactNode; onClose: () => void; tall?: boolean }) {
  const t = useTheme()
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ maxHeight: tall ? '92%' : '80%', backgroundColor: t.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: 30, gap: 12 }}>
          <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: t.colors.textFaint, opacity: 0.5 }} />
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

// ---------------------------------------------------------------- date / time fields

/** A date (or time) chip that opens the native picker; Android shows a dialog, iOS an inline spinner. */
function PickerChip({ value, mode, onChange, minimumDate }: { value: Date; mode: 'date' | 'time'; onChange: (d: Date) => void; minimumDate?: Date }) {
  const t = useTheme()
  const locale = useLocale()
  const [show, setShow] = useState(false)
  const label = mode === 'date' ? value.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : value.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  return (
    <>
      <Pressable onPress={() => setShow((s) => !s)} accessibilityRole="button" style={{ paddingHorizontal: 14, height: 40, borderRadius: 12, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Txt weight="600">{label}</Txt>
      </Pressable>
      {show && (
        <DateTimePicker value={value} mode={mode} minimumDate={mode === 'date' ? minimumDate : undefined} display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={(e: DateTimePickerEvent, d?: Date) => { setShow(Platform.OS === 'ios'); if (e.type !== 'dismissed' && d) onChange(d) }} />
      )}
    </>
  )
}

export function DateTimeRow({ label, value, onChange, minimumDate }: { label: string; value: Date; onChange: (d: Date) => void; minimumDate?: Date }) {
  return (
    <View style={{ gap: 6 }}>
      <Txt size="sm" muted weight="600">{label}</Txt>
      <Row gap={8} style={{ flexWrap: 'wrap' }}>
        <PickerChip value={value} mode="date" minimumDate={minimumDate} onChange={(d) => onChange(combineDateTime(d, value))} />
        <PickerChip value={value} mode="time" onChange={(d) => onChange(combineDateTime(value, d))} />
      </Row>
    </View>
  )
}

/** Search by date: pick a day (Android dialog / iOS sheet). */
export function DatePickerSheet({ onPick, onClose }: { onPick: (d: Date) => void; onClose: () => void }) {
  const r8 = useR8T()
  const [value, setValue] = useState(nowDate)
  if (Platform.OS === 'android') {
    return <DateTimePicker value={value} mode="date" maximumDate={value} onChange={(e: DateTimePickerEvent, d?: Date) => { onClose(); if (e.type === 'set' && d) onPick(d) }} />
  }
  return (
    <Sheet onClose={onClose}>
      <Txt weight="800" size="lg">{r8('r8.sd.button')}</Txt>
      <DateTimePicker value={value} mode="date" display="inline" onChange={(_e: DateTimePickerEvent, d?: Date) => { if (d) setValue(d) }} />
      <Button title={r8('r8.rem.next')} variant="gradient" onPress={() => { onClose(); onPick(value) }} />
    </Sheet>
  )
}

// ---------------------------------------------------------------- events

const EVENT_ERR: Record<EventDraftError, R8Key> = { title: 'r8.ev.err.title', start: 'r8.ev.err.start', past: 'r8.ev.err.past', end: 'r8.ev.err.end' }

/** New event (or edit one): name, description, start, optional end, location, optional call link. */
export function EventComposer({ editing, onClose, onSubmit }: { editing?: EventBody | null; onClose: () => void; onSubmit: (ev: EventBody) => Promise<void> }) {
  const t = useTheme()
  const r8 = useR8T()
  const [title, setTitle] = useState(editing?.title ?? '')
  const [description, setDescription] = useState(editing?.description ?? '')
  const [start, setStart] = useState<Date>(() => (editing ? new Date(editing.startsAt) : nextFullHour()))
  const [end, setEnd] = useState<Date | null>(() => (editing?.endsAt ? new Date(editing.endsAt) : null))
  const [location, setLocation] = useState(editing?.location ?? '')
  const [withCall, setWithCall] = useState(!!editing?.callLink)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function submit() {
    setErr(null)
    const id = editing?.id ?? Crypto.randomUUID()
    const checked = validateEventDraft(id, { title, description, startsAt: start, endsAt: end, location, callLink: withCall ? editing?.callLink : undefined }, nowMs())
    if ('error' in checked) { setErr(r8(EVENT_ERR[checked.error])); return }
    const ev = checked.event
    setBusy(true)
    try {
      if (withCall && !ev.callLink) {
        try { ev.callLink = callLinkUrl((await callLinksApi.create('video', ev.title, ev.startsAt)).token) }
        catch { setErr(r8('r8.ev.err.callLink')); return }
      }
      await onSubmit(ev)
      onClose()
    } catch (e) { setErr(errorMessage(e, r8('r8.ev.failed'))) } finally { setBusy(false) }
  }
  const input = { backgroundColor: t.colors.surfaceAlt, borderRadius: 12, color: t.colors.text, paddingHorizontal: 14, paddingVertical: 10, fontSize: t.font.md }
  return (
    <Sheet onClose={onClose} tall>
      <Row><Ionicons name="calendar" size={22} color={t.colors.primary} /><Txt weight="800" size="lg" style={{ flex: 1 }}>{r8(editing ? 'r8.ev.edit' : 'r8.ev.new')}</Txt></Row>
      <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
        <TextInput value={title} onChangeText={setTitle} placeholder={r8('r8.ev.title')} placeholderTextColor={t.colors.textFaint} maxLength={100} style={[input, { fontWeight: '700' }]} accessibilityLabel={r8('r8.ev.title')} />
        <TextInput value={description} onChangeText={setDescription} placeholder={r8('r8.ev.description')} placeholderTextColor={t.colors.textFaint} maxLength={500} multiline style={[input, { minHeight: 60 }]} accessibilityLabel={r8('r8.ev.description')} />
        <DateTimeRow label={r8('r8.ev.starts')} value={start} onChange={setStart} minimumDate={nowDate()} />
        {end ? (
          <View style={{ gap: 6 }}>
            <DateTimeRow label={r8('r8.ev.ends')} value={end} onChange={setEnd} minimumDate={start} />
            <Pressable onPress={() => setEnd(null)} accessibilityRole="button"><Txt size="sm" weight="700" color={t.colors.primary}>{r8('r8.ev.removeEnd')}</Txt></Pressable>
          </View>
        ) : (
          <Pressable onPress={() => setEnd(new Date(start.getTime() + 3_600_000))} accessibilityRole="button"><Txt size="sm" weight="700" color={t.colors.primary}>+ {r8('r8.ev.addEnd')}</Txt></Pressable>
        )}
        <TextInput value={location} onChangeText={setLocation} placeholder={r8('r8.ev.location')} placeholderTextColor={t.colors.textFaint} maxLength={200} style={input} accessibilityLabel={r8('r8.ev.location')} />
        <Row gap={12}>
          <Ionicons name="videocam-outline" size={20} color={t.colors.textMuted} />
          <View style={{ flex: 1 }}>
            <Txt weight="600">{r8('r8.ev.addCallLink')}</Txt>
            <Txt size="xs" muted>{r8('r8.ev.callLinkHint')}</Txt>
          </View>
          <Switch value={withCall} onValueChange={setWithCall} trackColor={{ true: t.colors.primary }} accessibilityLabel={r8('r8.ev.addCallLink')} />
        </Row>
        <Txt size="xs" faint>{r8('r8.ev.reminderHint')}</Txt>
        {!!err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
      </ScrollView>
      <Button title={r8(editing ? 'r8.ev.save' : 'r8.ev.create')} variant="gradient" icon="checkmark" loading={busy} onPress={() => { void submit() }} />
    </Sheet>
  )
}

/** Only the fields that changed, with '' to clear an optional one. */
export function eventPatch(before: EventBody, after: EventBody): Partial<Omit<EventBody, 'id' | 'rsvps'>> {
  const patch: Partial<Omit<EventBody, 'id' | 'rsvps'>> = {}
  if (after.title !== before.title) patch.title = after.title
  if (after.startsAt !== before.startsAt) patch.startsAt = after.startsAt
  for (const k of ['description', 'endsAt', 'location', 'callLink'] as const) if ((after[k] ?? '') !== (before[k] ?? '')) patch[k] = after[k] ?? ''
  return patch
}

const RSVP_KEY: Record<RsvpResponse, R8Key> = { going: 'r8.ev.going', maybe: 'r8.ev.maybe', no: 'r8.ev.no' }
const RSVP_ICON: Record<RsvpResponse, keyof typeof Ionicons.glyphMap> = { going: 'checkmark-circle', maybe: 'help-circle', no: 'close-circle' }

/** The event bubble: details, Going / Maybe / Can't go with counts, who answered, and the creator's edit/cancel. */
export function EventCard({ msg, mine, convKey, myId, nameOf, onEdit, onLongPress }: { msg: ChatMessage; mine: boolean; convKey: string; myId: string | null; nameOf: (userId: string) => string; onEdit: (m: ChatMessage) => void; onLongPress?: () => void }) {
  const t = useTheme()
  const r8 = useR8T()
  const locale = useLocale()
  const router = useRouter()
  const [listOpen, setListOpen] = useState(false)
  const ev = msg.body.event!
  const summary = rsvpSummary(ev, msg.senderId)
  const mineAnswer = myRsvp(ev, myId, msg.senderId)
  const over = eventIsOver(ev, nowMs())
  const fg = mine ? '#fff' : t.colors.text
  const sub = mine ? 'rgba(255,255,255,0.82)' : t.colors.textMuted
  const when = new Date(ev.startsAt).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  const until = ev.endsAt ? new Date(ev.endsAt).toLocaleString(locale, new Date(ev.endsAt).toDateString() === new Date(ev.startsAt).toDateString() ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null
  const answer = (r: RsvpResponse) => { void useMessageStore.getState().rsvpEvent(convKey, msg.id, r).catch((e) => Alert.alert(r8('r8.ev.failed'), errorMessage(e))) }
  const cancel = () => Alert.alert(r8('r8.ev.cancelQ'), r8('r8.ev.cancelHint'), [
    { text: r8('r8.ev.keep'), style: 'cancel' },
    { text: r8('r8.ev.cancel'), style: 'destructive', onPress: () => { void useMessageStore.getState().updateEvent(convKey, msg.id, { canceled: true }).catch((e) => Alert.alert(r8('r8.ev.failed'), errorMessage(e))) } }
  ])
  const openCall = () => {
    const token = ev.callLink?.split('/').filter(Boolean).pop()
    if (token) router.push({ pathname: '/call/[token]', params: { token } } as never)
  }
  return (
    <View style={{ minWidth: 240, gap: 8 }}>
      <Row gap={10} style={{ alignItems: 'flex-start' }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: mine ? 'rgba(255,255,255,0.2)' : t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="calendar" size={20} color={mine ? '#fff' : t.colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="800" color={fg} style={ev.canceled ? { textDecorationLine: 'line-through' } : undefined}>{ev.title}</Txt>
          <Txt size="sm" color={sub}>{when}{until ? ` – ${until}` : ''}</Txt>
          {ev.canceled ? <Txt size="xs" weight="700" color={mine ? '#FECACA' : t.colors.danger}>{r8('r8.ev.canceled')}</Txt>
            : over ? <Txt size="xs" color={sub}>{r8('r8.ev.over')}</Txt> : null}
        </View>
      </Row>
      {!!ev.location && <Row gap={6}><Ionicons name="location-outline" size={15} color={sub} /><Txt size="sm" color={sub} style={{ flex: 1 }}>{ev.location}</Txt></Row>}
      {!!ev.description && <Txt size="sm" color={fg}>{ev.description}</Txt>}
      {!!ev.callLink && !ev.canceled && (
        <Pressable onPress={openCall} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: mine ? 'rgba(255,255,255,0.22)' : t.colors.accentSoft }}>
          <Ionicons name="videocam" size={15} color={mine ? '#fff' : t.colors.primary} />
          <Txt size="sm" weight="700" color={mine ? '#fff' : t.colors.primary}>{r8('r8.ev.joinCall')}</Txt>
        </Pressable>
      )}
      {!ev.canceled && (
        <Row gap={6}>
          {RSVP_RESPONSES.map((r) => {
            const chosen = mineAnswer === r
            return (
              <Pressable key={r} onPress={() => answer(r)} onLongPress={onLongPress} delayLongPress={250} disabled={over} accessibilityRole="button" accessibilityState={{ selected: chosen }} accessibilityLabel={`${r8(RSVP_KEY[r])} ${summary[r].length}`}
                style={{ flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: 12, borderWidth: 1.5, borderColor: chosen ? (mine ? '#fff' : t.colors.primary) : 'transparent', backgroundColor: mine ? 'rgba(255,255,255,0.14)' : t.colors.surfaceAlt, opacity: over ? 0.6 : 1 }}>
                <Ionicons name={RSVP_ICON[r]} size={16} color={mine ? '#fff' : chosen ? t.colors.primary : t.colors.textMuted} />
                <Txt size="xs" weight="700" color={fg} numberOfLines={1}>{r8(RSVP_KEY[r])}</Txt>
                <Txt size="xs" color={sub}>{summary[r].length}</Txt>
              </Pressable>
            )
          })}
        </Row>
      )}
      <Row gap={14} style={{ flexWrap: 'wrap' }}>
        <Pressable onPress={() => setListOpen(true)} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="button"><Txt size="sm" weight="700" color={mine ? '#fff' : t.colors.primary}>{r8('r8.ev.responses')}</Txt></Pressable>
        {mine && !ev.canceled && !over && <Pressable onPress={() => onEdit(msg)} accessibilityRole="button"><Txt size="sm" weight="700" color={mine ? '#fff' : t.colors.primary}>{r8('r8.ev.edit')}</Txt></Pressable>}
        {mine && !ev.canceled && !over && <Pressable onPress={cancel} accessibilityRole="button"><Txt size="sm" weight="700" color={mine ? '#FECACA' : t.colors.danger}>{r8('r8.ev.cancel')}</Txt></Pressable>}
      </Row>
      {listOpen && (
        <Sheet onClose={() => setListOpen(false)}>
          <Txt weight="800" size="lg">{ev.title}</Txt>
          <ScrollView contentContainerStyle={{ gap: 12 }}>
            {RSVP_RESPONSES.map((r) => (
              <View key={r} style={{ gap: 4 }}>
                <Row gap={8}><Ionicons name={RSVP_ICON[r]} size={18} color={t.colors.primary} /><Txt weight="700">{r8(RSVP_KEY[r])} · {summary[r].length}</Txt></Row>
                {summary[r].length === 0
                  ? <Txt size="sm" muted style={{ paddingLeft: 26 }}>{r8('r8.ev.nobody')}</Txt>
                  : summary[r].map((uid) => <Txt key={uid} size="sm" style={{ paddingLeft: 26 }}>{nameOf(uid)}</Txt>)}
              </View>
            ))}
          </ScrollView>
        </Sheet>
      )}
    </View>
  )
}

// ---------------------------------------------------------------- system lines

/** "Ravi turned on Advanced chat privacy" — a centred pill, not a bubble. */
export function SystemLine({ msg, nameOf, bg, color }: { msg: ChatMessage; nameOf: (userId: string) => string; bg?: string; color?: string }) {
  const t = useTheme()
  const r8 = useR8T()
  const s = msg.body.system
  if (!s) return null
  // Disappearing-timer lines (23 Nov round) have their own wording.
  if (isTimerSystem(s)) return <TimerSystemLine msg={msg} nameOf={nameOf} bg={bg} color={color} />
  if (s.type === 'wallpaper') return <WallpaperLine fromMe={msg.fromMe} name={nameOf(s.by)} bg={bg} color={color} />
  const text = msg.fromMe ? r8(s.on ? 'r8.acp.youOn' : 'r8.acp.youOff') : r8(s.on ? 'r8.acp.nameOn' : 'r8.acp.nameOff', { name: nameOf(s.by) })
  return (
    <View style={{ alignSelf: 'center', maxWidth: '90%', flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: bg ?? t.colors.surfaceAlt }}>
      <Ionicons name={s.on ? 'shield-checkmark' : 'shield-outline'} size={13} color={color ?? t.colors.textMuted} />
      <Txt size="xs" weight="600" color={color ?? t.colors.textMuted} style={{ flexShrink: 1, textAlign: 'center' }}>{text}</Txt>
    </View>
  )
}

// ---------------------------------------------------------------- summarise unread

/** Banner shown when you open a chat with ≥10 unread; "Summarise" sends ONLY those unread messages. */
export function SummaryBanner({ unread, nameOf, onDismiss }: { unread: ChatMessage[]; nameOf: (userId: string) => string; onDismiss: () => void }) {
  const t = useTheme()
  const r8 = useR8T()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  async function run() {
    setOpen(true); setErr(null)
    if (text) return
    const items = buildSummaryInput(unread, nameOf)
    if (!items.length) { setErr(r8('r8.sum.empty')); return }
    setBusy(true)
    try { setText((await summarizeApi.summarize(items, summaryLang(useAppPrefs.getState().language))).summary) }
    catch (e) { setErr(errorMessage(e, r8('r8.sum.unavailable'))) } finally { setBusy(false) }
  }
  return (
    <>
      <Row gap={10} style={{ paddingHorizontal: 14, paddingVertical: 8, backgroundColor: t.colors.accentSoft }}>
        <Ionicons name="sparkles" size={16} color={t.colors.primary} />
        <Txt size="sm" weight="600" style={{ flex: 1 }}>{r8('r8.sum.banner', { n: unread.length })}</Txt>
        <Pressable onPress={() => { void run() }} accessibilityRole="button" style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, backgroundColor: t.colors.primary }}>
          <Txt size="sm" weight="700" color="#fff">{r8('r8.sum.button')}</Txt>
        </Pressable>
        <Pressable onPress={onDismiss} hitSlop={8} accessibilityRole="button" accessibilityLabel={r8('r8.sum.dismiss')}><Ionicons name="close" size={18} color={t.colors.textMuted} /></Pressable>
      </Row>
      {open && (
        <Sheet onClose={() => setOpen(false)}>
          <Row><Ionicons name="sparkles" size={22} color={t.colors.primary} /><Txt weight="800" size="lg" style={{ flex: 1 }}>{r8('r8.sum.title')}</Txt></Row>
          <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 10 }}>
            {busy && <ActivityIndicator color={t.colors.primary} />}
            {!!text && <View style={{ padding: 12, borderRadius: 14, backgroundColor: t.colors.accentSoft }}><Txt selectable>{text}</Txt></View>}
            {!!err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
            <Txt size="xs" faint>{r8('r8.sum.privacy')}</Txt>
          </ScrollView>
          <Button title={r8('r8.sum.close')} variant="secondary" onPress={() => setOpen(false)} />
        </Sheet>
      )}
    </>
  )
}

// ---------------------------------------------------------------- reminders

const PRESET_KEY: Record<ReminderPreset, R8Key> = { '1h': 'r8.rem.1h', tonight: 'r8.rem.tonight', tomorrow: 'r8.rem.tomorrow' }

/** "Remind me": in 1 hour / tonight 8 PM / tomorrow 9 AM / a date and time you pick. */
export function ReminderSheet({ onPick, onClose }: { onPick: (at: Date) => void; onClose: () => void }) {
  const t = useTheme()
  const r8 = useR8T()
  const [presets] = useState(() => reminderPresets(nowDate()))
  const [custom, setCustom] = useState<Date | null>(null)
  const [err, setErr] = useState<string | null>(null)
  return (
    <Sheet onClose={onClose}>
      <Row><Ionicons name="alarm-outline" size={22} color={t.colors.primary} /><Txt weight="800" size="lg" style={{ flex: 1 }}>{r8('r8.rem.title')}</Txt></Row>
      {presets.map((p) => (
        <Pressable key={p.key} onPress={() => onPick(p.at)} accessibilityRole="button" style={({ pressed }) => [{ paddingVertical: 12 }, pressed && { opacity: 0.6 }]}>
          <Txt weight="600">{r8(PRESET_KEY[p.key])}</Txt>
        </Pressable>
      ))}
      {custom ? (
        <View style={{ gap: 10 }}>
          <DateTimeRow label={r8('r8.rem.custom')} value={custom} onChange={setCustom} minimumDate={nowDate()} />
          {!!err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
          <Button title={r8('r8.rem.action')} variant="gradient" icon="alarm-outline" onPress={() => { if (validReminderTime(custom, nowMs())) onPick(custom); else setErr(r8('r8.rem.invalid')) }} />
        </View>
      ) : (
        <Pressable onPress={() => setCustom(nextFullHour())} accessibilityRole="button" style={({ pressed }) => [{ paddingVertical: 12 }, pressed && { opacity: 0.6 }]}>
          <Txt weight="600" color={t.colors.primary}>{r8('r8.rem.custom')}</Txt>
        </Pressable>
      )}
    </Sheet>
  )
}

/** Chat menu → Reminders: what's coming up in this chat, with cancel. */
export function RemindersListSheet({ chatKey, onJump, onClose }: { chatKey: string; onJump: (messageId: string) => void; onClose: () => void }) {
  const t = useTheme()
  const r8 = useR8T()
  const locale = useLocale()
  const all = useRound8Store((s) => s.reminders)
  const [now] = useState(nowMs)
  const list = remindersFor(all, chatKey, now)
  return (
    <Sheet onClose={onClose}>
      <Row><Ionicons name="alarm-outline" size={22} color={t.colors.primary} /><Txt weight="800" size="lg" style={{ flex: 1 }}>{r8('r8.rem.list')}</Txt></Row>
      <ScrollView contentContainerStyle={{ gap: 4 }}>
        {list.length === 0 && <Txt size="sm" muted>{r8('r8.rem.none')}</Txt>}
        {list.map((r) => (
          <Row key={r.id} gap={10} style={{ paddingVertical: 8 }}>
            <Pressable style={{ flex: 1 }} onPress={() => { onClose(); onJump(r.messageId) }} accessibilityRole="button">
              <Txt weight="700">{new Date(r.at).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</Txt>
              <Txt size="sm" muted numberOfLines={1}>{r.preview}</Txt>
            </Pressable>
            <Pressable onPress={() => { void cancelMessageReminder(r.id) }} hitSlop={8} accessibilityRole="button" accessibilityLabel={r8('r8.rem.cancel')}>
              <Ionicons name="close-circle-outline" size={22} color={t.colors.danger} />
            </Pressable>
          </Row>
        ))}
      </ScrollView>
    </Sheet>
  )
}

// ---------------------------------------------------------------- voice transcripts

/** The transcript (or its status) under a voice note. */
export function TranscriptView({ messageId, mine }: { messageId: string; mine: boolean }) {
  const t = useTheme()
  const r8 = useR8T()
  const tr = useRound8Store((s) => s.transcripts[messageId])
  if (!tr) return null
  const color = mine ? 'rgba(255,255,255,0.92)' : t.colors.textMuted
  const msg: Record<string, R8Key> = { unsupported: 'r8.tx.unsupported', empty: 'r8.tx.empty', failed: 'r8.tx.failed', denied: 'r8.tx.denied' }
  return (
    <View style={{ marginTop: 6, paddingTop: 6, borderTopWidth: 0.5, borderTopColor: mine ? 'rgba(255,255,255,0.3)' : t.colors.border, maxWidth: 260 }}>
      {tr.status === 'working'
        ? <Row gap={6}><ActivityIndicator size="small" color={color} /><Txt size="sm" color={color}>{r8('r8.tx.working')}</Txt></Row>
        : tr.status === 'done'
          ? <Txt size="sm" color={mine ? '#fff' : t.colors.text} selectable>{tr.text}</Txt>
          : <Txt size="sm" color={color} style={{ fontStyle: 'italic' }}>{r8(msg[tr.status])}</Txt>}
      {tr.status !== 'working' && (
        <Pressable onPress={() => useRound8Store.getState().setTranscript(messageId, null)} accessibilityRole="button" hitSlop={6}>
          <Txt size="xs" weight="700" color={color} style={{ marginTop: 4 }}>{r8('r8.tx.hide')}</Txt>
        </Pressable>
      )}
    </View>
  )
}

// ---------------------------------------------------------------- video notes

/**
 * Full-screen round camera: hold the button to record (≤60 s), let go to review, then send (TC-245).
 *  - Records at a fixed modest quality (Standard 480p / High 720p) so a note fits the upload limit; the camera's
 *    default (1080p, high bitrate) made a 15 s note larger than 25 MB.
 *  - Shows the time and the estimated size live, and stops at the limit.
 *  - Review: duration, the real file size, the maximum allowed; Send / Make it smaller / Re-record / Cancel.
 *  - "Hey Exi" lets go of the microphone while the recorder is open: with two recorders Android gives one of
 *    them silence, which made notes soundless.
 */
export function VideoNoteRecorder({ onRecorded, onClose, maxBytes = MAX_ATTACHMENT_BYTES }: { onRecorded: (v: { uri: string; durationMs: number }) => void; onClose: () => void; maxBytes?: number }) {
  const t = useTheme()
  const r8 = useR8T()
  const c30 = useC30T()
  const cam = useRef<CameraView>(null)
  const [camPerm, askCam] = useCameraPermissions()
  const [micPerm, askMic] = useMicrophonePermissions()
  const [ready, setReady] = useState(false)
  const [facing, setFacing] = useState<'front' | 'back'>('front')
  const [quality, setQuality] = useState<NoteQuality>('standard')
  const [recording, setRecording] = useState(false)
  const [ms, setMs] = useState(0)
  const [review, setReview] = useState<{ uri: string; durationMs: number; size: number } | null>(null)
  const [compressing, setCompressing] = useState(false)
  const started = useRef(0)
  const released = useRef(false)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const granted = !!camPerm?.granted && !!micPerm?.granted
  const capMs = maxDurationFor(maxBytes, quality, VIDEO_NOTE_MAX_SECONDS * 1000)
  useEffect(() => {
    if (camPerm && !camPerm.granted && camPerm.canAskAgain) void withSystemDialog(() => askCam())
  }, [camPerm, askCam])
  useEffect(() => {
    if (micPerm && !micPerm.granted && micPerm.canAskAgain) void withSystemDialog(() => askMic())
  }, [micPerm, askMic])
  useEffect(() => () => { if (timer.current) clearInterval(timer.current) }, [])
  // One microphone: "Hey Exi" pauses while the recorder is open and resumes after (not during a call).
  useEffect(() => {
    const held = (() => { try { return ExiWake.isRunning() } catch { return false } })()
    if (held) { try { ExiWake.pause() } catch { /* optional module */ } }
    return () => { if (held && useCallStore.getState().phase === 'idle') { try { ExiWake.resume() } catch { /* optional */ } } }
  }, [])

  async function start() {
    if (!ready || recording || !cam.current) return
    setRecording(true); setMs(0)
    started.current = nowMs()
    timer.current = setInterval(() => setMs(nowMs() - started.current), 250)
    try {
      // The audio session must allow recording, or the camera records picture only (silent video notes on
      // iOS; harmless on Android). Switched back to playback below.
      released.current = false
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }).catch(() => {})
      if (released.current || !cam.current) {
        // Let go while the audio was being set up: nothing recorded.
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
        if (timer.current) { clearInterval(timer.current); timer.current = null }
        setRecording(false)
        Alert.alert(r8('r8.vn.short'))
        return
      }
      const res = await cam.current.recordAsync({ maxDuration: Math.floor(capMs / 1000), maxFileSize: maxBytes })
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
      const durationMs = Math.min(capMs, nowMs() - started.current)
      if (timer.current) { clearInterval(timer.current); timer.current = null }
      setRecording(false)
      if (!res?.uri) return
      if (durationMs < 800) { Alert.alert(r8('r8.vn.short')); return }
      const size = (() => { try { return new File(res.uri).size } catch { return 0 } })()
      setReview({ uri: res.uri, durationMs, size })
    } catch {
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
      if (timer.current) { clearInterval(timer.current); timer.current = null }
      setRecording(false)
      Alert.alert(r8('r8.vn.failed'))
    }
  }
  function stop() { released.current = true; try { cam.current?.stopRecording() } catch { /* not recording */ } }

  async function compress() {
    if (!review || compressing) return
    setCompressing(true)
    try {
      const out = await ExiCalls.prepareStatusVideo(review.uri, review.durationMs + 500, 480, 480, COMPRESS.shortSide, COMPRESS.bitrate)
      setReview({ uri: out.uri, durationMs: out.durationMs || review.durationMs, size: out.size })
    } catch { Alert.alert(c30('c30.vn.compressFailed')) } finally { setCompressing(false) }
  }

  const size = 280
  const estimate = estimateBytes(ms, quality)
  const liveState = sizeState(estimate, maxBytes)
  if (review) {
    const st = sizeState(review.size, maxBytes)
    const actions = reviewActions(review.size, maxBytes, true)
    return (
      <Modal visible animationType="fade" onRequestClose={onClose}>
        <ScrollView style={{ flex: 1, backgroundColor: '#000' }} contentContainerStyle={{ alignItems: 'center', gap: 18, padding: 24, paddingTop: 48 }}>
          <Txt color="#fff" weight="800" size="lg">{c30('c30.vn.review')}</Txt>
          <NoteReviewPlayer key={review.uri} uri={review.uri} size={240} />
          <View style={{ alignSelf: 'stretch', borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 16, paddingVertical: 8 }}>
            {[
              { k: c30('c30.vn.duration'), v: formatClock(review.durationMs), c: '#fff' },
              { k: c30('c30.vn.sizeLabel'), v: formatSize(review.size), c: st === 'over' ? '#F87171' : st === 'near' ? '#FBBF24' : '#fff' },
              { k: c30('c30.vn.maxLabel'), v: formatSize(maxBytes), c: '#fff' }
            ].map((r) => (
              <Row key={r.k} style={{ paddingVertical: 8 }}>
                <Txt color="rgba(255,255,255,0.7)" style={{ flex: 1 }}>{r.k}</Txt>
                <Txt color={r.c} weight="800">{r.v}</Txt>
              </Row>
            ))}
          </View>
          {st === 'over' && <Txt color="#F87171" style={{ textAlign: 'center' }}>{c30('c30.vn.over', { size: formatSize(review.size), max: formatSize(maxBytes) })}</Txt>}
          {compressing
            ? <Row gap={10}><ActivityIndicator color="#fff" /><Txt color="#fff">{c30('c30.vn.compressing')}</Txt></Row>
            : (
              <View style={{ alignSelf: 'stretch', gap: 10 }}>
                {actions.send && <Button title={c30('c30.vn.send')} icon="send" onPress={() => onRecorded({ uri: review.uri, durationMs: review.durationMs })} />}
                {actions.compress && <Button title={c30('c30.vn.compress')} icon="contract-outline" onPress={() => void compress()} />}
                <Button title={c30('c30.vn.rerecord')} icon="refresh" variant="secondary" onPress={() => { setReview(null); setMs(0) }} />
                <Button title={c30('c30.vn.cancel')} variant="ghost" onPress={onClose} />
              </View>
            )}
        </ScrollView>
      </Modal>
    )
  }
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', gap: 22, padding: 24 }}>
        {!granted ? (
          <View style={{ alignItems: 'center', gap: 14 }}>
            <Ionicons name="videocam-off-outline" size={42} color="#fff" />
            <Txt color="#fff" style={{ textAlign: 'center' }}>{r8('r8.vn.perm')}</Txt>
            <Button title={r8('r8.vn.cancel')} variant="secondary" onPress={onClose} />
          </View>
        ) : (
          <>
            <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', borderWidth: 4, borderColor: recording ? t.colors.danger : 'rgba(255,255,255,0.3)' }}>
              <CameraView ref={cam} style={{ flex: 1 }} facing={facing} mode="video" mute={false}
                videoQuality={NOTE_QUALITY[quality].videoQuality} videoBitrate={NOTE_QUALITY[quality].videoBitrate} onCameraReady={() => setReady(true)} />
            </View>
            {/* Live: time, and the size so far against the limit. */}
            <View style={{ alignItems: 'center', gap: 4 }}>
              <Txt color="#fff" weight="800" size="xl" style={{ fontVariant: ['tabular-nums'] }}>{formatClock(ms)}</Txt>
              <Txt color={liveState === 'over' ? '#F87171' : liveState === 'near' ? '#FBBF24' : 'rgba(255,255,255,0.75)'} size="sm" weight="600">
                {c30('c30.vn.estimate', { size: formatSize(estimate), max: formatSize(maxBytes) })}
              </Txt>
              {recording && liveState !== 'ok' && <Txt color="#FBBF24" size="xs" style={{ textAlign: 'center' }}>{c30('c30.vn.near', { max: formatSize(maxBytes) })}</Txt>}
              {!recording && <Txt color="#fff" weight="600" size="sm">{r8('r8.vn.hold')}</Txt>}
            </View>
            {!recording && (
              <Row gap={8}>
                <Txt color="rgba(255,255,255,0.7)" size="sm">{c30('c30.vn.quality')}</Txt>
                {(['standard', 'high'] as NoteQuality[]).map((q) => (
                  <Pressable key={q} onPress={() => setQuality(q)} accessibilityRole="button" accessibilityState={{ selected: quality === q }}
                    style={{ paddingHorizontal: 12, height: 30, borderRadius: 15, justifyContent: 'center', backgroundColor: quality === q ? '#fff' : 'rgba(255,255,255,0.15)' }}>
                    <Txt size="sm" weight="700" color={quality === q ? '#000' : '#fff'}>{c30(q === 'standard' ? 'c30.vn.q.standard' : 'c30.vn.q.high')}</Txt>
                  </Pressable>
                ))}
              </Row>
            )}
            <Row gap={36}>
              <Pressable onPress={onClose} disabled={recording} accessibilityRole="button" accessibilityLabel={r8('r8.vn.cancel')} style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center', opacity: recording ? 0.4 : 1 }}>
                <Ionicons name="close" size={26} color="#fff" />
              </Pressable>
              <Pressable onPressIn={() => { void start() }} onPressOut={stop} disabled={!ready} accessibilityRole="button" accessibilityLabel={r8('r8.vn.hold')}
                style={{ width: 84, height: 84, borderRadius: 42, borderWidth: 5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', opacity: ready ? 1 : 0.5 }}>
                <View style={{ width: recording ? 34 : 64, height: recording ? 34 : 64, borderRadius: recording ? 8 : 32, backgroundColor: t.colors.danger }} />
              </Pressable>
              <Pressable onPress={() => setFacing((f) => (f === 'front' ? 'back' : 'front'))} disabled={recording} accessibilityRole="button" accessibilityLabel={r8('r8.vn.flip')} style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center', opacity: recording ? 0.4 : 1 }}>
                <Ionicons name="camera-reverse-outline" size={24} color="#fff" />
              </Pressable>
            </Row>
          </>
        )}
      </View>
    </Modal>
  )
}

/** Review player: plays the recorded note WITH sound (media mode, loudspeaker); says so if there is no sound. */
function NoteReviewPlayer({ uri, size }: { uri: string; size: number }) {
  const c30 = useC30T()
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = false })
  const [noAudio, setNoAudio] = useState(false)
  useEffect(() => {
    let alive = true
    void prepareVideoSound(player, useCallStore.getState().phase).then(() => { if (alive) { try { player.volume = 1; player.play() } catch { /* released */ } } })
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') { try { setNoAudio(player.availableAudioTracks.length === 0) } catch { setNoAudio(false) } }
    })
    return () => { alive = false; sub.remove() }
  }, [player])
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: '#111' }}>
        <VideoView player={player} style={{ width: size, height: size }} contentFit="cover" nativeControls={false} />
      </View>
      {noAudio && <Row gap={6}><Ionicons name="volume-mute" size={14} color="#FBBF24" /><Txt size="sm" color="#FBBF24" style={{ textAlign: 'center' }}>{c30('c30.vn.noSound')}</Txt></Row>}
    </View>
  )
}

/**
 * Sound on for a video note. The muted preview loop never touched the audio session, so after a call or a
 * voice-note recording Android could still be in communication mode (earpiece, call volume) or the player
 * could be left ducked, and "tap for sound" stayed silent. Put the phone back in normal loudspeaker
 * playback (as voice messages do — not during a call), take audio focus, full volume, then unmute.
 */
async function noteSoundOn(p: VideoPlayer) {
  const phase = useCallStore.getState().phase
  if (phase === 'idle' || phase === 'ended') {
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldRouteThroughEarpiece: false }).catch(() => {})
  }
  try { p.audioMixingMode = 'doNotMix'; p.volume = 1 } catch { /* released */ }
  setNote(p, { muted: false, loop: false, restart: true })
}
function noteSoundOff(p: VideoPlayer) {
  try { p.audioMixingMode = 'mixWithOthers' } catch { /* released */ }
  setNote(p, { muted: true, loop: true })
}

function VideoNotePlayer({ uri, size, onLongPress }: { uri: string; size: number; onLongPress?: () => void }) {
  const r8 = useR8T()
  const [withSound, setWithSound] = useState(false)
  const c30 = useC30T()
  // Muted preview loop that doesn't interrupt other apps' audio.
  const player = useVideoPlayer(uri, (p) => { p.audioMixingMode = 'mixWithOthers'; p.muted = true; p.loop = true; p.play() })
  // A note recorded without a sound track (TC-245) says so instead of offering "tap for sound".
  const [noAudio, setNoAudio] = useState(false)
  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') { try { setNoAudio(player.availableAudioTracks.length === 0) } catch { setNoAudio(false) } }
    })
    return () => sub.remove()
  }, [player])
  function toggle() {
    const next = !withSound
    setWithSound(next)
    if (next) void noteSoundOn(player); else noteSoundOff(player)
  }
  return (
    <Pressable onPress={toggle} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="button" accessibilityLabel={r8('r8.vn.tapSound')} style={{ width: size, height: size }}>
      <VideoView player={player} style={{ width: size, height: size }} contentFit="cover" nativeControls={false} />
      {!withSound && (
        <View style={{ position: 'absolute', bottom: 12, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <Ionicons name="volume-mute" size={12} color="#fff" />
          <Txt size="xs" color="#fff">{noAudio ? c30('c30.vn.noSoundPlay') : r8('r8.vn.tapSound')}</Txt>
        </View>
      )}
    </Pressable>
  )
}

/** A round video note: plays muted on a loop in the chat; tap to hear it from the start. */
export function VideoNoteBubble({ msg, onLongPress }: { msg: ChatMessage; onLongPress?: () => void }) {
  const t = useTheme()
  const b = msg.body
  const { uri, loading, needsTap, download, error } = useTransferMedia(b.transferId, b.mimeType, msg.localUri, b.fileName, msg.conversationKey)
  const size = 210
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: '#111', alignItems: 'center', justifyContent: 'center' }}>
      {uri && !error ? <VideoNotePlayer uri={uri} size={size} onLongPress={onLongPress} /> : null}
      {!uri && loading ? <ActivityIndicator color="#fff" /> : null}
      {needsTap ? <Pressable onPress={download} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="button" style={{ padding: 14, borderRadius: 30, backgroundColor: 'rgba(0,0,0,0.55)' }}><Ionicons name="download-outline" size={26} color="#fff" /></Pressable> : null}
      {error ? <Ionicons name="videocam-off-outline" size={34} color={t.colors.textFaint} /> : null}
      {!!b.durationMs && <View style={{ position: 'absolute', top: 14, alignSelf: 'center', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.5)' }}><Txt size="xs" color="#fff">{formatDuration(b.durationMs)}</Txt></View>}
      {msg.state === 'sending' && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>}
    </View>
  )
}

/** 21 Dec (tester row 18): "Gowthami set a wallpaper for this chat" / "You set a wallpaper for this chat". */
function WallpaperLine({ fromMe, name, bg, color }: { fromMe: boolean; name: string; bg?: string; color?: string }) {
  const t = useTheme()
  const lk = useLkT()
  return (
    <View style={{ alignSelf: 'center', maxWidth: '90%', flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: bg ?? t.colors.surfaceAlt }}>
      <Ionicons name="image-outline" size={13} color={color ?? t.colors.textMuted} />
      <Txt size="xs" weight="600" color={color ?? t.colors.textMuted} style={{ flexShrink: 1, textAlign: 'center' }}>{fromMe ? lk('lk.wp.lineYou') : lk('lk.wp.lineThem', { name })}</Txt>
    </View>
  )
}
