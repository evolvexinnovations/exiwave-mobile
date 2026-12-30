import { useEffect, useMemo, useRef, useState } from 'react'
import { View, ScrollView, Pressable, Alert, ActivityIndicator } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Button, Divider } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { DateTimeField } from '../../features/privacy/DateTimeField'
import { validateTimerRule, statusAt, clockOffset, msUntilNextChange, defaultPeriod, afterStartPicked, formatDuration, type TimerStatus } from '../../features/privacy/timerRuleModel'
import { privacyApi } from '../../modules/privacy'
import type { PolicyView, TimerRuleView } from '../../modules/types'
import { useLocale } from '../../core/i18n'
import { useTimer1212T, type Timer1212Key } from '../../core/i18n/extra/timer1212'
import { errorMessage } from '../../shared/errors'

/**
 * 12 Dec (owner): Timer Rules.
 *
 * One period per channel - a start and an end date + time - during which one-to-one messages (or calls) to you are
 * held off. It is active only inside that period and simply stops at the end: the server compares the time on every
 * attempt, so it ends on time with the app closed, on every device, in any timezone, with nothing to switch off.
 * Group chats (messages, media, calls, being added) are never affected - see PolicyEvaluator / TimerRulesIT.
 *
 * Before: the screen set a weekly "only reachable between HH:MM and HH:MM" schedule. It never ended, read the
 * opposite way to what people meant ("10:30-22:00" kept messages OUT the rest of every day), and its refusals also
 * cost group members each other's encryption keys. That schedule is switched off by migration V100.
 */
type Ch = 'MESSAGE' | 'CALL'

export default function TimerRules() {
  const t = useTheme()
  const s = useTimer1212T()
  const locale = useLocale()
  const router = useRouter()
  const qc = useQueryClient()
  const policy = useQuery({ queryKey: ['policy'], queryFn: privacyApi.policy })
  const p = policy.data
  const [channel, setChannel] = useState<Ch>('MESSAGE')

  // The server's clock, as far as this phone can tell (corrects a phone whose clock is wrong).
  const offset = useMemo(() => clockOffset(p?.serverTime, Date.now()), [p?.serverTime])
  const [tick, setTick] = useState(0)
  void tick // re-render trigger only
  const now = Date.now() + offset
  const rules: TimerRuleView[] = useMemo(() => p?.timerRules ?? [], [p?.timerRules])
  const rule = rules.find((r) => r.channel === channel) ?? null
  const status: TimerStatus | 'OFF' = rule ? statusAt(rule.startsAt, rule.endsAt, now) : 'OFF'

  // Re-render exactly when a rule starts or ends (no polling), and every 30 s so "past" checks stay true.
  // When a status changes, re-read the policy so every screen agrees with the server.
  const lastStatuses = useRef('')
  useEffect(() => {
    const key = rules.map((r) => `${r.channel}:${statusAt(r.startsAt, r.endsAt, Date.now() + offset)}`).join(',')
    if (lastStatuses.current && lastStatuses.current !== key) void qc.invalidateQueries({ queryKey: ['policy'] })
    lastStatuses.current = key
    const next = msUntilNextChange(rules, Date.now() + offset)
    const wait = Math.min(next === null ? 30_000 : next + 300, 30_000)
    const id = setTimeout(() => setTick((n) => n + 1), Math.max(250, wait))
    return () => clearTimeout(id)
  }, [rules, offset, tick, qc])

  const what = s(`tr12.what.${channel}` as Timer1212Key)
  const fmt = (iso: string | Date) => {
    const d = typeof iso === 'string' ? new Date(iso) : iso
    try { return d.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) } catch { return d.toString() }
  }
  const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return '' } })()

  if (policy.isLoading) {
    return (
      <Screen>
        <Header title={s('tr12.title')} onBack={() => router.back()} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={FEATURE.share} /></View>
      </Screen>
    )
  }
  if (!p) {
    return (
      <Screen>
        <Header title={s('tr12.title')} onBack={() => router.back()} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
          <Ionicons name="cloud-offline-outline" size={36} color={t.colors.textMuted} />
          <Txt muted style={{ textAlign: 'center' }}>{s('tr12.loadError')}</Txt>
          <Button title={s('tr12.retry')} variant="secondary" onPress={() => void policy.refetch()} />
        </View>
      </Screen>
    )
  }

  return (
    <Screen>
      <Header title={s('tr12.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }} keyboardShouldPersistTaps="handled">
        <Txt muted>{s('tr12.intro')}</Txt>
        <Row style={{ gap: 10, alignItems: 'flex-start', backgroundColor: FEATURE.share + '14', borderRadius: t.radius.md, padding: 12, borderWidth: 1, borderColor: FEATURE.share + '40' }}>
          <Ionicons name="people-outline" size={18} color={FEATURE.share} style={{ marginTop: 1 }} />
          <Txt size="sm" style={{ flex: 1 }}>{s('tr12.groups')}</Txt>
        </Row>

        <Row style={{ backgroundColor: t.colors.surface, borderRadius: t.radius.md, padding: 4 }}>
          {(['MESSAGE', 'CALL'] as Ch[]).map((c) => {
            const r = rules.find((x) => x.channel === c)
            const st = r ? statusAt(r.startsAt, r.endsAt, now) : null
            return (
              <Pressable key={c} onPress={() => setChannel(c)} accessibilityRole="tab" accessibilityState={{ selected: channel === c }}
                style={{ flex: 1, height: 40, borderRadius: 9, backgroundColor: channel === c ? FEATURE.share : 'transparent', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}>
                <Txt weight="700" color={channel === c ? '#fff' : t.colors.textMuted}>{s(`tr12.tab.${c}` as Timer1212Key)}</Txt>
                {st === 'ACTIVE' && <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: channel === c ? '#fff' : t.colors.success }} />}
                {st === 'SCHEDULED' && <View style={{ width: 7, height: 7, borderRadius: 4, borderWidth: 1.5, borderColor: channel === c ? '#fff' : FEATURE.share }} />}
              </Pressable>
            )
          })}
        </Row>

        <StatusCard status={status} rule={rule} fmt={fmt} what={what} channel={channel}
          onRemoved={(v) => qc.setQueryData(['policy'], v)} />

        <Editor key={`${channel}:${rule?.startsAt ?? ''}:${rule?.endsAt ?? ''}`} channel={channel} now={now} existing={status === 'SCHEDULED' || status === 'ACTIVE' ? rule : null}
          onSaved={(v) => qc.setQueryData(['policy'], v)} />

        <Txt size="xs" faint>{s('tr12.tz').replace('{tz}', tz || p.timezone)}</Txt>
      </ScrollView>
    </Screen>
  )
}

function StatusCard({ status, rule, fmt, what, channel, onRemoved }: {
  status: TimerStatus | 'OFF'; rule: TimerRuleView | null; fmt: (iso: string) => string; what: string; channel: Ch; onRemoved: (v: PolicyView) => void
}) {
  const t = useTheme()
  const s = useTimer1212T()
  const [busy, setBusy] = useState(false)
  const color = status === 'ACTIVE' ? t.colors.success : status === 'SCHEDULED' ? FEATURE.share : t.colors.textMuted
  const icon = status === 'ACTIVE' ? 'hourglass' : status === 'SCHEDULED' ? 'calendar' : status === 'EXPIRED' ? 'checkmark-done' : 'time-outline'
  const line = s(`tr12.line.${status}` as Timer1212Key).replace('{what}', what)
    .replace('{start}', rule ? fmt(rule.startsAt) : '').replace('{end}', rule ? fmt(rule.endsAt) : '')

  async function remove() {
    setBusy(true)
    try { onRemoved(await privacyApi.clearTimer(channel)) }
    catch (e) { Alert.alert(s('tr12.title'), errorMessage(e)) }
    finally { setBusy(false) }
  }
  const confirmOff = () => Alert.alert(s('tr12.offTitle'), s('tr12.offBody').replace('{what}', what), [
    { text: s('tr12.cancel'), style: 'cancel' },
    { text: s('tr12.turnOff'), style: 'destructive', onPress: () => { void remove() } }
  ])

  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ gap: 10 }}>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: color + '22', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={18} color={color} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, backgroundColor: color + '22' }} accessibilityLabel={s(`tr12.status.${status}` as Timer1212Key)}>
            <Txt size="xs" weight="800" color={color}>{s(`tr12.status.${status}` as Timer1212Key)}</Txt>
          </View>
        </View>
      </Row>
      <Txt>{line}</Txt>
      {rule && status !== 'OFF' && (
        <View style={{ gap: 6 }}>
          <Row><Txt size="sm" muted style={{ width: 70 }}>{s('tr12.starts')}</Txt><Txt size="sm" weight="600" style={{ flex: 1 }}>{fmt(rule.startsAt)}</Txt></Row>
          <Row><Txt size="sm" muted style={{ width: 70 }}>{s('tr12.ends')}</Txt><Txt size="sm" weight="600" style={{ flex: 1 }}>{fmt(rule.endsAt)}</Txt></Row>
        </View>
      )}
      {(status === 'ACTIVE' || status === 'SCHEDULED') && <Button title={s('tr12.turnOff')} variant="secondary" icon="close-circle-outline" onPress={confirmOff} loading={busy} />}
      {status === 'EXPIRED' && <Button title={s('tr12.remove')} variant="ghost" onPress={() => { void remove() }} loading={busy} />}
    </Card>
  )
}

function Editor({ channel, now, existing, onSaved }: { channel: Ch; now: number; existing: TimerRuleView | null; onSaved: (v: PolicyView) => void }) {
  const t = useTheme()
  const s = useTimer1212T()
  const [open, setOpen] = useState(!existing)
  const init = existing ? { start: new Date(existing.startsAt), end: new Date(existing.endsAt) } : defaultPeriod(now)
  const [start, setStart] = useState<Date>(init.start)
  const [end, setEnd] = useState<Date>(init.end)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  // An active rule's start is already behind us: changing it keeps "from now".
  const effectiveStart = existing && new Date(existing.startsAt).getTime() <= now && start.getTime() === new Date(existing.startsAt).getTime() ? new Date(now) : start
  const err = validateTimerRule(effectiveStart, end, now)

  if (!open) {
    return <Button title={s('tr12.change')} variant="secondary" icon="create-outline" onPress={() => setOpen(true)} />
  }

  async function save() {
    if (err) return
    setSaving(true); setServerError(null)
    try {
      const v = await privacyApi.setTimer(channel, effectiveStart.toISOString(), end.toISOString())
      onSaved(v)
      Alert.alert(s('tr12.title'), s('tr12.saved'))
    } catch (e) {
      console.warn('[timer-rules] save failed', e)
      setServerError(errorMessage(e)) // shown inline; the form keeps what was entered
    } finally { setSaving(false) }
  }

  return (
    <Card style={{ gap: 12 }}>
      <Txt weight="700">{existing ? s('tr12.change') : s('tr12.new')}</Txt>
      <View style={{ gap: 6 }}>
        <Txt size="sm" weight="600" muted>{s('tr12.starts')}</Txt>
        <DateTimeField value={start} now={now} label={s('tr12.starts')} testID="timer-start"
          onChange={(d) => { const n = afterStartPicked(d, end, start, now); setStart(n.start); setEnd(n.end); setServerError(null) }} />
      </View>
      <Divider />
      <View style={{ gap: 6 }}>
        <Txt size="sm" weight="600" muted>{s('tr12.ends')}</Txt>
        <DateTimeField value={end} now={now} label={s('tr12.ends')} testID="timer-end" onChange={(d) => { setEnd(d); setServerError(null) }} />
      </View>
      {!err && <Txt size="sm" muted>{s('tr12.duration').replace('{d}', formatDuration(end.getTime() - Math.max(effectiveStart.getTime(), now)))}</Txt>}
      {(err || serverError) && (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle" size={16} color={t.colors.danger} style={{ marginTop: 2 }} />
          <Txt size="sm" weight="600" color={t.colors.danger} style={{ flex: 1 }}>{err ? s(`tr12.err.${err}` as Timer1212Key) : serverError}</Txt>
        </View>
      )}
      <Button title={s('tr12.save')} variant="gradient" onPress={() => void save()} loading={saving} disabled={!!err} />
      {existing && <Button title={s('tr12.cancel')} variant="ghost" onPress={() => setOpen(false)} />}
    </Card>
  )
}
