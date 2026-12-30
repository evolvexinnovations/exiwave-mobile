import { useState } from 'react'
import { View, Pressable, Linking, Alert } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { Txt, Row } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useExiT, type ExiKey } from '../../core/i18n/extra/exi'
import { remindersApi } from '../../modules/lists'
import { memoryApi } from '../../modules/memory'
import { assistantApi } from '../../modules/assistant'
import { useCallStore } from '../../core/calls/callStore'
import { cancelLocalAlarm } from './alarms'
import { capFromServer, type CapId } from './capabilities'
import { dateTimeLabel } from '../../shared/time'
import { tint } from './ui/tint'
import { ExiMediaCard } from './media/ExiMediaCard'
import { ExiImageCard } from './ExiImageCard'
import { EXI_IMAGE_ACTION } from './exiImageModel'
import { RingStatusNote } from '../reminders/RingStatusNote'
import type { AssistantAction, AssistantResult, ReminderView, ImportantDateView, MemoryEntry } from '../../modules/types'

/**
 * What an Exi bubble shows BELOW its text, driven by the server's `actions[]` (the source of truth —
 * a card is rendered only for an action with ok:true and a record; failures show as an honest
 * "couldn't…" row) and by the status (confirmation / clarification / capability prompts).
 */
export interface CardHandlers {
  onAsk: (text: string) => void
  onConfirm: (confirmationId: string) => void
  onEnable: (cap: CapId, resend: { text: string; timezone?: string; language?: string } | null) => void
  /** Unused since 23 Nov (the song plays inside the card); kept so older callers still type-check. */
  onPlay?: (kind: 'youtube' | 'spotify', query: string, url: string) => void
}

const MONTHS: ExiKey[] = ['exi.m1', 'exi.m2', 'exi.m3', 'exi.m4', 'exi.m5', 'exi.m6', 'exi.m7', 'exi.m8', 'exi.m9', 'exi.m10', 'exi.m11', 'exi.m12']

// ---------------------------------------------------------------- building blocks

/**
 * A compact card: tinted icon tile, a title, a meta line (and optional note), then one or two text
 * buttons. Inset on the bubble's surface with a hairline, no shadow — a record, not a poster.
 */
function Card({ icon, color, title, meta, tag, note, actions, onPress }: {
  icon: keyof typeof Ionicons.glyphMap; color: string; title: string; meta?: string; tag?: string; note?: React.ReactNode; actions?: React.ReactNode; onPress?: () => void
}) {
  const t = useTheme()
  const body = (
    <View style={{ borderRadius: 14, borderWidth: 0.5, borderColor: t.colors.border, backgroundColor: t.colors.surfaceAlt, padding: 12, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: tint(color, t.dark), alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={18} color={color} />
        </View>
        <View style={{ flexShrink: 1, flexGrow: 1, gap: 2, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Txt weight="700" style={{ flexShrink: 1 }}>{title}</Txt>
            {tag && <View style={{ backgroundColor: tint(color, t.dark), borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 }}><Txt size="xs" weight="700" color={color}>{tag}</Txt></View>}
          </View>
          {!!meta && <Txt size="sm" muted>{meta}</Txt>}
          {note}
        </View>
      </View>
      {actions && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap', marginLeft: 48 - 12 }}>{actions}</View>}
    </View>
  )
  return onPress ? <Pressable onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.75 }}>{body}</Pressable> : body
}

/** A text button: no fill, 44pt tall target, coloured label. Two of these read as a card's footer. */
function TextBtn({ label, onPress, color, icon }: { label: string; onPress: () => void; color?: string; icon?: keyof typeof Ionicons.glyphMap }) {
  const t = useTheme()
  const c = color ?? t.colors.text
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 10 }, pressed && { backgroundColor: tint(c, t.dark) }]}>
      {icon && <Ionicons name={icon} size={15} color={c} />}
      <Txt size="sm" weight="700" color={c}>{label}</Txt>
    </Pressable>
  )
}

/** A soft chip used for clarification options ("Which Ravi?"): tinted fill, coloured label. */
function ChoiceChip({ label, onPress, color }: { label: string; onPress: () => void; color: string }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, backgroundColor: tint(color, t.dark), borderWidth: 0.5, borderColor: pressed ? color : 'transparent', maxWidth: '100%' }]}>
      <Txt size="sm" weight="600" color={color} numberOfLines={2}>{label}</Txt>
    </Pressable>
  )
}

/** The one filled button in a bubble: the action Exi is waiting on (Yes, go ahead / Call / Enable). */
export function PrimaryBtn({ label, onPress, icon, color }: { label: string; onPress: () => void; icon?: keyof typeof Ionicons.glyphMap; color?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: color ?? FEATURE.exi, borderRadius: 12, minHeight: 44, paddingVertical: 10, paddingHorizontal: 16, alignSelf: 'flex-start', maxWidth: '100%' }, pressed && { opacity: 0.85 }]}>
      {icon && <Ionicons name={icon} size={16} color="#fff" />}
      <Txt color="#fff" weight="700" style={{ flexShrink: 1 }}>{label}</Txt>
    </Pressable>
  )
}

function DoneLine({ icon, text, color }: { icon: keyof typeof Ionicons.glyphMap; text: string; color: string }) {
  return (
    <Row gap={8} style={{ alignItems: 'flex-start' }}>
      <Ionicons name={icon} size={16} color={color} style={{ marginTop: 2 }} />
      <Txt size="sm" color={color} style={{ flexShrink: 1 }}>{text}</Txt>
    </Row>
  )
}

// ---------------------------------------------------------------- reminder / alarm

function recurrenceKey(r?: string | null): ExiKey | null {
  switch (r) { case 'DAILY': return 'exi.rec.daily'; case 'WEEKLY': return 'exi.rec.weekly'; case 'MONTHLY': return 'exi.rec.monthly'; case 'YEARLY': return 'exi.rec.yearly'; case 'WEEKDAYS': return 'exi.rec.weekdays'; default: return null }
}

export function ReminderCard({ reminder, cancelledNow }: { reminder: ReminderView; cancelledNow?: boolean }) {
  const t = useTheme()
  const x = useExiT()
  const router = useRouter()
  const qc = useQueryClient()
  const [state, setState] = useState<'live' | 'cancelled' | 'failed'>(cancelledNow || reminder.state === 'CANCELLED' ? 'cancelled' : 'live')
  const alarm = reminder.kind === 'ALARM'
  const rec = recurrenceKey(reminder.recurrence)
  const color = alarm ? FEATURE.share : FEATURE.circles
  async function cancel() {
    Alert.alert(x('exi.card.cancelQ'), reminder.label, [{ text: x('exi.card.keep'), style: 'cancel' }, { text: x('exi.card.cancel'), style: 'destructive', onPress: async () => {
      try { await remindersApi.cancel(reminder.id); await cancelLocalAlarm(reminder.id); setState('cancelled'); qc.invalidateQueries({ queryKey: ['reminders'] }) }
      catch { setState('failed') }
    } }])
  }
  return (
    <Card icon={alarm ? 'alarm' : 'notifications'} color={color} title={reminder.label} meta={dateTimeLabel(reminder.at || reminder.dueAt)}
      tag={rec ? x(rec) : alarm ? x('exi.rem.alarm') : undefined}
      note={state === 'cancelled' ? <Txt size="xs" weight="700" faint>{x('exi.card.cancelled')}</Txt> : state === 'failed' ? <Txt size="xs" weight="700" color={t.colors.danger}>{x('exi.card.cancelFailed')}</Txt> : reminder.state === 'SCHEDULED' ? <RingStatusNote /> : null}
      actions={state === 'live' ? (
        <>
          <TextBtn label={x('exi.card.edit')} color={color} onPress={() => router.push({ pathname: '/lists', params: { tab: 'reminders', reminder: reminder.id } })} />
          <TextBtn label={x('exi.card.cancel')} color={t.colors.textMuted} onPress={cancel} />
        </>
      ) : undefined} />
  )
}

// ---------------------------------------------------------------- important date

export function DateCard({ date }: { date: ImportantDateView }) {
  const t = useTheme()
  const x = useExiT()
  const router = useRouter()
  const qc = useQueryClient()
  const [gone, setGone] = useState(false)
  const days = date.remindDaysBefore ?? []
  const advance = days.length === 0 ? x('exi.card.noReminder')
    : days.map((d) => (d === 0 ? x('exi.card.onTheDay') : x('exi.card.daysBefore').replace('{n}', String(d)))).join(', ')
  const when = `${x(MONTHS[Math.max(0, Math.min(11, (date.month ?? 1) - 1))])} ${date.day}${date.year ? `, ${date.year}` : ''}`
  return (
    <Card icon="gift" color={FEATURE.share} title={date.label} meta={when} tag={x('exi.card.everyYear')}
      note={gone ? <Txt size="xs" weight="700" faint>{x('exi.card.deleted')}</Txt> : <Txt size="xs" muted>{x('exi.card.reminds')}: {advance}</Txt>}
      actions={gone ? undefined : (
        <>
          <TextBtn label={x('exi.card.edit')} color={FEATURE.share} onPress={() => router.push({ pathname: '/settings/dates', params: { edit: date.id } })} />
          <TextBtn label={x('exi.card.delete')} color={t.colors.textMuted} onPress={() => Alert.alert(x('exi.card.deleteDateQ'), date.label, [{ text: x('exi.card.keep'), style: 'cancel' }, { text: x('exi.card.delete'), style: 'destructive', onPress: async () => { try { await assistantApi.dates.remove(date.id); setGone(true); qc.invalidateQueries({ queryKey: ['exi', 'dates'] }); qc.invalidateQueries({ queryKey: ['reminders'] }) } catch { /* message stays */ } } }])} />
        </>
      )} />
  )
}

// ---------------------------------------------------------------- memory

export function MemoryCard({ entry }: { entry: MemoryEntry }) {
  const t = useTheme()
  const x = useExiT()
  const qc = useQueryClient()
  const [gone, setGone] = useState(false)
  return (
    <Card icon="bulb" color={FEATURE.exi} title={x('exi.card.remembered')} meta={entry.content}
      note={gone ? <Txt size="xs" weight="700" faint>{x('exi.card.forgotten')}</Txt> : null}
      actions={gone ? undefined : <TextBtn label={x('exi.card.forget')} color={t.colors.textMuted} onPress={async () => { try { await memoryApi.remove(entry.id); setGone(true); qc.invalidateQueries({ queryKey: ['memory'] }) } catch { /* keep */ } }} />} />
  )
}

// ---------------------------------------------------------------- call

export function CallCard({ calleeId, name, media }: { calleeId: string; name: string; media: 'AUDIO' | 'VIDEO' }) {
  const x = useExiT()
  const startOutgoing = useCallStore((s) => s.startOutgoing)
  const [state, setState] = useState<'ready' | 'calling' | 'failed'>('ready')
  const t = useTheme()
  return (
    <Card icon={media === 'VIDEO' ? 'videocam' : 'call'} color={FEATURE.calls} title={name} meta={x(media === 'VIDEO' ? 'exi.card.videoCall' : 'exi.card.audioCall')}
      note={state === 'failed' ? <Txt size="xs" color={t.colors.danger}>{x('exi.card.callFailed')}</Txt> : null}
      actions={state !== 'calling' ? <PrimaryBtn label={x('exi.card.callNow').replace('{name}', name)} icon="call" color={FEATURE.calls} onPress={async () => { setState('calling'); try { await startOutgoing(calleeId, media) } catch { setState('failed') } }} /> : undefined} />
  )
}

// ---------------------------------------------------------------- capability prompt

const CAP_LABEL: Record<CapId, ExiKey> = {
  memory: 'exi.enable.memory', reminders: 'exi.enable.reminders', dates: 'exi.enable.dates', voice: 'exi.enable.voice',
  notifications: 'exi.enable.notifications', contacts: 'exi.enable.contacts', chats: 'exi.enable.chats', heyExi: 'exi.enable.heyExi'
}

function CapabilityPrompt({ result, h }: { result: AssistantResult; h: CardHandlers }) {
  const x = useExiT()
  const router = useRouter()
  const cap = capFromServer(result.capability)
  const req = (result.data?.request as { text?: string; timezone?: string; language?: string } | undefined)
  const resend = req?.text ? { text: req.text, timezone: req.timezone, language: req.language } : null
  const d = result.data as { contactUserId?: string; userId?: string; phone?: string; phoneNumber?: string; name?: string } | undefined
  const contactId = d?.contactUserId || d?.userId
  const phone = d?.phone || d?.phoneNumber
  if (result.capability === 'calling') {
    // Calling is not possible right now: offer the honest alternatives (spec §2).
    return (
      <Row gap={4} style={{ flexWrap: 'wrap' }}>
        {contactId && <TextBtn label={x('exi.openContact')} icon="person" color={FEATURE.calls} onPress={() => router.push({ pathname: '/contact/[id]', params: { id: contactId } })} />}
        {phone && <TextBtn label={x('exi.openPhone')} icon="call" color={FEATURE.calls} onPress={() => { Linking.openURL(`tel:${phone}`).catch(() => {}) }} />}
        {!contactId && !phone && <TextBtn label={x('exi.openContacts')} icon="people" color={FEATURE.calls} onPress={() => router.push('/contacts')} />}
      </Row>
    )
  }
  if (!cap) return null
  return (
    <Card icon="flash" color={FEATURE.exi} title={x('exi.capCard.title')} meta={x('exi.capCard.body')}
      actions={<PrimaryBtn label={x(CAP_LABEL[cap])} onPress={() => h.onEnable(cap, resend)} />} />
  )
}

// ---------------------------------------------------------------- the whole block

function asRecord<T>(a: AssistantAction): T | null { return a.record && typeof a.record === 'object' ? (a.record as unknown as T) : null }

export function ResultExtras({ result, h }: { result: AssistantResult; h: CardHandlers }) {
  const t = useTheme()
  const x = useExiT()
  const actions = Array.isArray(result.actions) ? result.actions : []
  const data = (result.data ?? {}) as Record<string, unknown>
  const nodes: React.ReactNode[] = []
  // A picture Exi created (2 Dec).
  if (result.action === EXI_IMAGE_ACTION && result.status === 'DONE') nodes.push(<ExiImageCard key="img" result={result} />)

  actions.forEach((a, i) => {
    if (!a.ok) {
      if (a.tool === 'final_answer' || a.tool === 'ask_clarification') return
      nodes.push(<DoneLine key={`e${i}`} icon="alert-circle" color={t.colors.danger} text={`${x('exi.card.failed')}${a.error ? ` ${a.error}` : ''}`} />)
      return
    }
    switch (a.tool) {
      case 'create_reminder': case 'update_reminder': {
        const r = asRecord<ReminderView>(a); if (!r?.id) return
        nodes.push(<ReminderCard key={`r${i}`} reminder={r} />); return
      }
      case 'cancel_reminder': {
        const r = asRecord<ReminderView>(a)
        nodes.push(<DoneLine key={`c${i}`} icon="checkmark-circle" color={t.colors.textMuted} text={`${x('exi.card.reminderCancelled')}${r?.label ? `: ${r.label}` : ''}`} />); return
      }
      case 'create_important_date': case 'update_important_date': {
        const d = asRecord<ImportantDateView>(a); if (!d?.id) return
        nodes.push(<DateCard key={`d${i}`} date={d} />); return
      }
      case 'delete_important_date': {
        const d = asRecord<ImportantDateView>(a)
        nodes.push(<DoneLine key={`dd${i}`} icon="checkmark-circle" color={t.colors.textMuted} text={`${x('exi.card.dateDeleted')}${d?.label ? `: ${d.label}` : ''}`} />); return
      }
      case 'save_memory': {
        const m = asRecord<MemoryEntry>(a); if (!m?.id) return
        nodes.push(<MemoryCard key={`m${i}`} entry={m} />); return
      }
      default: return // searches, lookups, final_answer: nothing to show
    }
  })

  // Legacy shape (older server): reminder.create without actions[] but with data.reminderId/dueAt.
  if (actions.length === 0 && result.status === 'DONE' && result.action === 'reminder.create' && typeof data.reminderId === 'string' && typeof data.dueAt === 'string') {
    nodes.push(<ReminderCard key="legacy" reminder={{ id: data.reminderId, clientReminderId: null, label: String(data.label ?? ''), dueAt: data.dueAt, timezone: '', state: 'SCHEDULED', createdAt: '', firedAt: null, kind: 'REMINDER', recurrence: 'NONE' }} />)
  }

  if (result.status === 'NEEDS_CONFIRMATION' && result.confirmationId) {
    const calleeId = typeof data.calleeId === 'string' ? data.calleeId : null
    if (calleeId) nodes.push(<CallCard key="call" calleeId={calleeId} name={String(data.name ?? '')} media={data.media === 'VIDEO' ? 'VIDEO' : 'AUDIO'} />)
    else nodes.push(<PrimaryBtn key="confirm" label={x('exi.confirmGo')} icon="checkmark" color={FEATURE.calls} onPress={() => h.onConfirm(result.confirmationId!)} />)
  }

  if (result.status === 'DONE' && result.action === 'call' && data.call && typeof data.call === 'object') {
    const c = data.call as { calleeId?: string }
    if (c.calleeId) nodes.push(<DoneLine key="calling" icon="call" color={t.colors.textMuted} text={x('exi.card.callStarted')} />)
  }

  if (result.status === 'NEEDS_CLARIFICATION') {
    const opts = Array.isArray(data.options) ? (data.options as (string | { label?: string; value?: string })[]) : []
    const cands = Array.isArray(data.candidates) ? (data.candidates as { userId?: string; name?: string }[]) : []
    const chips: { label: string; value: string }[] = [
      ...opts.map((o) => (typeof o === 'string' ? { label: o, value: o } : { label: o.label ?? o.value ?? '', value: o.value ?? o.label ?? '' })).filter((c) => c.label),
      ...cands.map((c) => ({ label: c.name ?? '', value: c.name ?? '' })).filter((c) => c.label)
    ]
    if (chips.length) nodes.push(
      <Row key="chips" gap={8} style={{ flexWrap: 'wrap' }}>
        {chips.map((c, i) => <ChoiceChip key={i} label={c.label} color={FEATURE.exi} onPress={() => h.onAsk(c.value)} />)}
      </Row>
    )
  }

  if (result.status === 'NEEDS_CAPABILITY') nodes.push(<CapabilityPrompt key="cap" result={result} h={h} />)

  // "Play …": the song plays right here in the chat (embedded player, 23 Nov rows 60/61).
  if ((result.action === 'youtube.handoff' || result.action === 'spotify.handoff') && typeof data.url === 'string') {
    nodes.push(<ExiMediaCard key="play" result={result} />)
  }

  if (result.status === 'FAILED' && typeof data.errorCode === 'string' && __DEV__) nodes.push(<Txt key="code" size="xs" faint>{data.errorCode}</Txt>)
  if (!nodes.length) return null
  return <View style={{ gap: 8 }}>{nodes}</View>
}
