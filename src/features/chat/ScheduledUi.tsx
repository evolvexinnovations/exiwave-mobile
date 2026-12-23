import { useEffect, useState } from 'react'
import { View, Pressable, ScrollView, Alert } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useLocale, useT } from '../../core/i18n'
import { useSmT, type SmKey } from '../../core/i18n/extra/scheduled1203'
import { errorMessage, ApiError } from '../../shared/errors'
import { scheduledApi } from '../../modules/scheduled'
import { Sheet, DateTimeRow } from './round8Ui'
import { schedulePresets, validScheduleTime, scheduledFor, type LocalScheduled } from './scheduledModel'
import { useScheduledStore } from './scheduledStore'
import { reconcileScheduled, sendFromPhone } from './scheduledSync'

// Impure reads outside render (React Compiler).
const nowMs = () => Date.now()
const nowDate = () => new Date()
function inTwoHours(): Date { const d = new Date(Date.now() + 2 * 3_600_000); d.setMinutes(0, 0, 0); return d }

export function formatWhen(iso: string | Date, locale: string): string {
  return new Date(iso).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

/** Hold Send → pick when: quick picks or a custom date & time. */
export function ScheduleSheet({ title, hint, onPick, onClose }: { title?: string; hint?: string; onPick: (at: Date) => void; onClose: () => void }) {
  const t = useTheme()
  const sm = useSmT()
  const [presets] = useState(() => schedulePresets(nowDate()))
  const [custom, setCustom] = useState<Date | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const locale = useLocale()
  return (
    <Sheet onClose={onClose}>
      <Row><Ionicons name="time-outline" size={22} color={t.colors.primary} /><Txt weight="800" size="lg" style={{ flex: 1 }}>{title ?? sm('sm.title')}</Txt></Row>
      <Txt size="sm" muted>{hint ?? sm('sm.hint')}</Txt>
      {presets.map((p) => (
        <Pressable key={p.key} onPress={() => onPick(p.at)} accessibilityRole="button" style={({ pressed }) => [{ paddingVertical: 12, flexDirection: 'row', justifyContent: 'space-between' }, pressed && { opacity: 0.6 }]}>
          <Txt weight="600">{sm(`sm.${p.key}` as SmKey)}</Txt>
          <Txt size="sm" muted>{formatWhen(p.at, locale)}</Txt>
        </Pressable>
      ))}
      {custom ? (
        <View style={{ gap: 10 }}>
          <DateTimeRow label={sm('sm.when')} value={custom} onChange={(d) => { setErr(null); setCustom(d) }} minimumDate={nowDate()} />
          {!!err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
          <Button title={sm('sm.action')} variant="gradient" icon="time-outline"
            onPress={() => { if (validScheduleTime(custom, nowMs())) onPick(custom); else setErr(sm('sm.invalid')) }} />
        </View>
      ) : (
        <Pressable onPress={() => setCustom(inTwoHours())} accessibilityRole="button" style={({ pressed }) => [{ paddingVertical: 12 }, pressed && { opacity: 0.6 }]}>
          <Txt weight="600" color={t.colors.primary}>{sm('sm.custom')}</Txt>
        </Pressable>
      )}
    </Sheet>
  )
}

/** Banner above the composer: "2 scheduled" → the list. */
export function ScheduledBanner({ chatKey, onOpen }: { chatKey: string; onOpen: () => void }) {
  const t = useTheme()
  const sm = useSmT()
  const items = useScheduledStore((s) => s.items)
  const mine = scheduledFor(items, chatKey)
  const has = mine.length > 0
  // While this chat has scheduled messages, check every 30 s so sent ones appear here promptly.
  useEffect(() => {
    if (!has) return
    void reconcileScheduled()
    const timer = setInterval(() => { void reconcileScheduled() }, 30_000)
    return () => clearInterval(timer)
  }, [has])
  if (!has) return null
  const failed = mine.some((m) => m.status === 'FAILED')
  return (
    <Pressable onPress={onOpen} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginBottom: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: t.colors.surfaceAlt }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={failed ? 'alert-circle-outline' : 'time-outline'} size={18} color={failed ? t.colors.danger : t.colors.primary} />
      <Txt size="sm" weight="600" style={{ flex: 1 }}>{mine.length === 1 ? sm('sm.bannerOne') : sm('sm.banner', { n: mine.length })}</Txt>
      <Ionicons name="chevron-forward" size={16} color={t.colors.textMuted} />
    </Pressable>
  )
}

/** This chat's scheduled messages: when, text, status; send now, change time, delete. */
export function ScheduledListSheet({ chatKey, onClose }: { chatKey: string; onClose: () => void }) {
  const t = useTheme()
  const sm = useSmT()
  const tr = useT()
  const locale = useLocale()
  const items = useScheduledStore((s) => s.items)
  const list = scheduledFor(items, chatKey)
  const [moving, setMoving] = useState<LocalScheduled | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const fail = (e: unknown) => {
    // 409: it was sent (or is being sent) meanwhile — refresh so the chat shows it.
    if (e instanceof ApiError && e.status === 409) { void reconcileScheduled(true); return }
    Alert.alert(sm('sm.list'), errorMessage(e))
  }
  const sendNow = async (l: LocalScheduled) => {
    setBusy(l.id)
    try {
      if (!l.status || l.status === 'SCHEDULED') await scheduledApi.cancel(l.id)
      await sendFromPhone({ ...l, phoneTried: false })
    } catch (e) { fail(e) } finally { setBusy(null) }
  }
  const remove = (l: LocalScheduled) => Alert.alert(sm('sm.delete'), sm('sm.deleteQ'), [
    { text: tr('common.cancel'), style: 'cancel' },
    { text: sm('sm.delete'), style: 'destructive', onPress: () => {
      setBusy(l.id)
      void scheduledApi.cancel(l.id).then(() => useScheduledStore.getState().remove(l.id)).catch(fail).finally(() => setBusy(null))
    } }
  ])
  const move = async (l: LocalScheduled, at: Date) => {
    setMoving(null); setBusy(l.id)
    try {
      const v = await scheduledApi.reschedule(l.id, at.toISOString())
      useScheduledStore.getState().patch(l.id, { sendAt: v.sendAt, status: v.status })
    } catch (e) { fail(e) } finally { setBusy(null) }
  }

  if (moving) return <ScheduleSheet title={sm('sm.change')} onClose={() => setMoving(null)} onPick={(at) => void move(moving, at)} />
  return (
    <Sheet onClose={onClose}>
      <Row><Ionicons name="time-outline" size={22} color={t.colors.primary} /><Txt weight="800" size="lg" style={{ flex: 1 }}>{sm('sm.list')}</Txt></Row>
      <ScrollView contentContainerStyle={{ gap: 10 }}>
        {list.length === 0 && <Txt size="sm" muted>{sm('sm.none')}</Txt>}
        {list.map((l) => {
          const st = l.status ?? 'SCHEDULED'
          return (
            <View key={l.id} style={{ padding: 12, borderRadius: 14, backgroundColor: t.colors.surfaceAlt, gap: 6, opacity: busy === l.id ? 0.6 : 1 }}>
              <Row gap={8}>
                <Txt weight="700" style={{ flex: 1 }}>{formatWhen(l.sendAt, locale)}</Txt>
                <Txt size="xs" weight="600" color={st === 'FAILED' ? t.colors.danger : t.colors.textMuted}>{sm(`sm.st.${st === 'CANCELLED' || st === 'SENT' ? 'SENDING' : st}` as SmKey)}</Txt>
              </Row>
              <Txt size="sm" numberOfLines={4}>{String(l.body.text ?? '')}</Txt>
              {st === 'FAILED' && !!l.reason && <Txt size="xs" color={t.colors.danger}>{l.reason}</Txt>}
              <Row gap={14} style={{ marginTop: 4 }}>
                <ActionLink icon="send-outline" label={sm('sm.sendNow')} disabled={!!busy || st === 'SENDING'} onPress={() => void sendNow(l)} />
                {st === 'SCHEDULED' && <ActionLink icon="create-outline" label={sm('sm.change')} disabled={!!busy} onPress={() => setMoving(l)} />}
                <ActionLink icon="trash-outline" label={sm('sm.delete')} danger disabled={!!busy || st === 'SENDING'} onPress={() => remove(l)} />
              </Row>
            </View>
          )
        })}
      </ScrollView>
    </Sheet>
  )
}

function ActionLink({ icon, label, onPress, danger, disabled }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean; disabled?: boolean }) {
  const t = useTheme()
  const c = danger ? t.colors.danger : t.colors.primary
  return (
    <Pressable onPress={disabled ? undefined : onPress} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} hitSlop={6}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}>
      <Ionicons name={icon} size={16} color={c} />
      <Txt size="sm" weight="600" color={c}>{label}</Txt>
    </Pressable>
  )
}
