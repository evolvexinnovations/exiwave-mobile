import { useState } from 'react'
import { View, Pressable, Switch, ActivityIndicator, ScrollView, Modal, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row, Button, IconButton, Screen } from '../../ui/components'
import { useTheme, FEATURE, BRAND } from '../../ui/theme'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { useExiT, type ExiKey } from '../../core/i18n/extra/exi'
import { useCapabilities, CAP_ORDER, type CapId, type CapState } from './capabilities'
import { heyExiChecks, openOverlaySettings, requestBatteryExemption, HEY_EXI_OFFERED } from './wake'
import { openExactAlarmSettings } from './alarms'

/**
 * "What Exi can do" — the welcome + capability setup panel (spec §2/§13). Shown on first open of the
 * Exi tab and again from the "What can Exi do" chip / Settings. Every switch performs the real
 * action (server setting, OS permission, preference); nothing is shown as on unless it really is.
 */
const META: Record<CapId, { icon: keyof typeof import('@expo/vector-icons').Ionicons.glyphMap; color: string; title: ExiKey; hint: ExiKey; perm: ExiKey }> = {
  memory: { icon: 'bulb', color: FEATURE.exi, title: 'exi.cap.memory.title', hint: 'exi.cap.memory.hint', perm: 'exi.cap.memory.perm' },
  reminders: { icon: 'alarm', color: FEATURE.circles, title: 'exi.cap.reminders.title', hint: 'exi.cap.reminders.hint', perm: 'exi.cap.reminders.perm' },
  dates: { icon: 'gift', color: FEATURE.share, title: 'exi.cap.dates.title', hint: 'exi.cap.dates.hint', perm: 'exi.cap.dates.perm' },
  voice: { icon: 'mic', color: BRAND.cyan, title: 'exi.cap.voice.title', hint: 'exi.cap.voice.hint', perm: 'exi.cap.voice.perm' },
  notifications: { icon: 'notifications', color: FEATURE.chats, title: 'exi.cap.notifications.title', hint: 'exi.cap.notifications.hint', perm: 'exi.cap.notifications.perm' },
  contacts: { icon: 'call', color: FEATURE.calls, title: 'exi.cap.contacts.title', hint: 'exi.cap.contacts.hint', perm: 'exi.cap.contacts.perm' },
  chats: { icon: 'chatbubbles', color: FEATURE.chats, title: 'exi.cap.chats.title', hint: 'exi.cap.chats.hint', perm: 'exi.cap.none' },
  heyExi: { icon: 'ear', color: FEATURE.exi, title: 'exi.cap.heyExi.title', hint: 'exi.cap.heyExi.hint', perm: 'exi.cap.heyExi.perm' }
}

function CapRow({ cap, onEnable, onDisable, busy }: { cap: CapState; onEnable: () => void; onDisable: () => void; busy: boolean }) {
  const t = useTheme()
  const x = useExiT()
  const m = META[cap.id]
  const unavailable = !cap.implemented || !cap.available
  const status: { key: ExiKey; color: string } = unavailable
    ? { key: 'exi.cap.unavailable', color: t.colors.textFaint }
    : cap.enabled ? { key: cap.setupIncomplete ? 'exi.cap.almost' : 'exi.cap.on', color: cap.setupIncomplete ? '#F59E0B' : t.colors.success }
    : cap.permission === 'blocked' ? { key: 'exi.cap.permBlocked', color: t.colors.danger }
    : cap.setting && cap.permission === 'denied' ? { key: 'exi.cap.permNeeded', color: '#F59E0B' }
    : { key: 'exi.cap.off', color: t.colors.textMuted }
  return (
    <View style={{ gap: 8, paddingVertical: 12, borderTopWidth: 0.5, borderTopColor: t.colors.border }}>
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: unavailable ? t.colors.surfaceAlt : m.color, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={m.icon} size={19} color={unavailable ? t.colors.textFaint : '#fff'} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt weight="700">{x(m.title)}</Txt>
          <Txt size="sm" muted>{x(m.hint)}</Txt>
          <Row gap={6} style={{ marginTop: 2, flexWrap: 'wrap' }}>
            <Txt size="xs" weight="700" color={status.color}>{x(status.key)}</Txt>
            {!unavailable && m.perm !== 'exi.cap.none' && <Txt size="xs" faint>· {x(m.perm)}</Txt>}
          </Row>
        </View>
        {busy ? <ActivityIndicator color={m.color} /> : unavailable ? null : (
          <Switch accessibilityLabel={x(m.title)} value={cap.enabled} onValueChange={(v) => (v ? onEnable() : onDisable())} trackColor={{ true: m.color }} />
        )}
      </Row>
      {!unavailable && cap.setting && cap.permission !== 'granted' && cap.permission !== 'none' && !busy && (
        <Button title={x(cap.permission === 'blocked' ? 'exi.cap.openSettings' : 'exi.cap.allow')} variant="secondary" style={{ height: 40 }} onPress={onEnable} />
      )}
      {cap.id === 'reminders' && cap.enabled && cap.setupIncomplete && (
        <Pressable onPress={() => { void openExactAlarmSettings() }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: t.colors.surfaceAlt, borderRadius: 12, padding: 10 }}>
          <Ionicons name="time" size={18} color={FEATURE.circles} /><Txt size="sm" style={{ flex: 1 }}>{x('exi.cap.exact.row')}</Txt><Ionicons name="chevron-forward" size={16} color={t.colors.textFaint} />
        </Pressable>
      )}
    </View>
  )
}

export function SetupPanel({ onDone, firstRun, name }: { onDone?: () => void; firstRun?: boolean; name?: string }) {
  const t = useTheme()
  const x = useExiT()
  const { caps, enable, disable } = useCapabilities()
  const [busy, setBusy] = useState<CapId | null>(null)
  const [heyPct, setHeyPct] = useState<number | null>(null)
  const [checks, setChecks] = useState(() => heyExiChecks())
  const setOnboarded = useAppPrefs((s) => s.setExiOnboarded)
  async function run(id: CapId, on: boolean) {
    setBusy(id)
    try {
      if (on) { if (id === 'heyExi') setHeyPct(0); await enable(id, setHeyPct); if (id === 'heyExi') setChecks(heyExiChecks()) }
      else await disable(id)
    } finally { setBusy(null); setHeyPct(null) }
  }
  const enabledCount = CAP_ORDER.filter((id) => caps[id].enabled).length
  return (
    <View style={{ gap: t.spacing.md }}>
      {firstRun && (
        <View style={{ gap: 6 }}>
          <Txt size="xxl" weight="800">{x('exi.welcome.title').replace('{name}', name || '')}</Txt>
          <Txt muted>{x('exi.welcome.body')}</Txt>
          <Txt muted>{x('exi.welcome.talk')}</Txt>
        </View>
      )}
      <View style={{ backgroundColor: t.colors.card, borderRadius: 18, borderWidth: 0.5, borderColor: t.colors.border, paddingHorizontal: 14, paddingBottom: 4 }}>
        <Row style={{ paddingVertical: 12 }}>
          <Txt weight="800" style={{ flex: 1 }}>{x('exi.setup.title')}</Txt>
          <Txt size="xs" faint>{enabledCount}/{CAP_ORDER.length} {x('exi.setup.on')}</Txt>
        </Row>
        {CAP_ORDER.map((id) => <CapRow key={id} cap={caps[id]} busy={busy === id} onEnable={() => run(id, true)} onDisable={() => run(id, false)} />)}
      </View>
      <View style={{ backgroundColor: t.colors.card, borderRadius: 18, borderWidth: 0.5, borderColor: t.colors.border, paddingHorizontal: 14, paddingBottom: 4 }}>
        <Row style={{ paddingVertical: 12 }}><Txt weight="800" style={{ flex: 1 }}>{x('exi.setup.more')}</Txt></Row>
        <CapRow cap={caps.chats} busy={busy === 'chats'} onEnable={() => run('chats', true)} onDisable={() => run('chats', false)} />
        {caps.heyExi.implemented && (
          <>
            {HEY_EXI_OFFERED && <CapRow cap={caps.heyExi} busy={busy === 'heyExi'} onEnable={() => run('heyExi', true)} onDisable={() => run('heyExi', false)} />}
            {heyPct !== null && <Txt size="xs" muted style={{ paddingBottom: 8 }}>{x('exi.heyExi.downloading')} {heyPct}%</Txt>}
            {caps.heyExi.enabled && (
              <View style={{ gap: 8, paddingBottom: 10 }}>
                <Txt size="xs" faint>{x('exi.heyExi.battery')}</Txt>
                {!checks.overlay && (
                  <Pressable onPress={openOverlaySettings} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: t.colors.surfaceAlt, borderRadius: 12, padding: 10 }}>
                    <Ionicons name="warning" size={18} color={t.colors.danger} /><Txt size="sm" style={{ flex: 1 }}>{x('exi.heyExi.overlay')}</Txt><Ionicons name="chevron-forward" size={16} color={t.colors.textFaint} />
                  </Pressable>
                )}
                {!checks.battery && (
                  <Pressable onPress={requestBatteryExemption} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: t.colors.surfaceAlt, borderRadius: 12, padding: 10 }}>
                    <Ionicons name="battery-half" size={18} color={FEATURE.calls} /><Txt size="sm" style={{ flex: 1 }}>{x('exi.heyExi.batteryFix')}</Txt><Ionicons name="chevron-forward" size={16} color={t.colors.textFaint} />
                  </Pressable>
                )}
              </View>
            )}
          </>
        )}
      </View>
      <Txt size="xs" faint style={{ textAlign: 'center' }}>{x('exi.setup.privacy')}</Txt>
      {onDone && <Button title={x(firstRun ? 'exi.setup.start' : 'exi.setup.done')} variant="gradient" onPress={() => { setOnboarded(true); onDone() }} />}
    </View>
  )
}

/** The panel as a sheet, for the "What can Exi do" chip and the Settings link. */
export function SetupSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme()
  const x = useExiT()
  return (
    <Modal visible={visible} animationType="slide" presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'} onRequestClose={onClose}>
      <Screen>
        <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md }}>
          <Txt size="xl" weight="800" style={{ flex: 1 }}>{x('exi.whatCanDo')}</Txt>
          <IconButton name="close" onPress={onClose} />
        </Row>
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 0, gap: t.spacing.md }}>
          <View style={{ gap: 6 }}>
            {(['exi.can.answer', 'exi.can.remember', 'exi.can.remind', 'exi.can.dates', 'exi.can.call', 'exi.can.chats', 'exi.can.media'] as ExiKey[]).map((k) => (
              <Row key={k} gap={8}><Ionicons name="checkmark-circle" size={16} color={FEATURE.exi} /><Txt size="sm" style={{ flex: 1 }}>{x(k)}</Txt></Row>
            ))}
          </View>
          <SetupPanel onDone={onClose} />
        </ScrollView>
      </Screen>
    </Modal>
  )
}
