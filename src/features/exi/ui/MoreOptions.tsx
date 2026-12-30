import { useState } from 'react'
import { View, Pressable, Switch, ActivityIndicator, Text, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { EXI } from './exiTheme'
import { useCapabilities, type CapId } from '../capabilities'
import { heyExiChecks, openOverlaySettings, requestBatteryExemption, HEY_EXI_OFFERED } from '../wake'
import { useExi1212T } from '../../../core/i18n/extra/exi1212'
import { useExiT } from '../../../core/i18n/extra/exi'

/**
 * 12 Dec (owner): "More options" - two settings, each doing the real thing (same capability registry as the full
 * Exi settings, so both places always agree):
 *   A. Exi can read my chats  - the local preference; a privacy line says what that means while it's on.
 *   B. Hey Exi - always listening - starts / stops the on-phone wake-word service (mic permission, one-time model).
 * `collapsible`: in a conversation it starts as one slim row with both statuses and opens on tap.
 */
export function MoreOptions({ collapsible, onAllSettings }: { collapsible?: boolean; onAllSettings: () => void }) {
  const s = useExi1212T()
  const x = useExiT()
  const { caps, enable, disable } = useCapabilities()
  const [open, setOpen] = useState(!collapsible)
  const [busy, setBusy] = useState<CapId | null>(null)
  const [pct, setPct] = useState<number | null>(null)
  const [error, setError] = useState<CapId | null>(null)
  const [checks, setChecks] = useState(() => { try { return heyExiChecks() } catch { return { overlay: true, battery: true } } })

  const chatsOn = caps.chats.setting
  const hey = caps.heyExi
  const heySupported = hey.implemented && hey.available
  const heyOn = hey.enabled
  const heyNeedsMic = heySupported && hey.setting && !heyOn && hey.permission !== 'granted'

  async function toggle(id: CapId, on: boolean) {
    setBusy(id); setError(null)
    try {
      if (on) {
        if (id === 'heyExi') setPct(0)
        const ok = await enable(id, setPct)
        if (!ok && id === 'chats') setError(id) // Hey Exi explains its own failures (permission, download)
        if (id === 'heyExi') { try { setChecks(heyExiChecks()) } catch { /* optional module */ } }
      } else await disable(id)
    } catch { setError(id) } finally { setBusy(null); setPct(null) }
  }

  if (collapsible && !open) {
    return (
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={s('x12.more')} accessibilityState={{ expanded: false }}
        style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: EXI.radius.md, backgroundColor: EXI.surface, borderWidth: 1, borderColor: EXI.hairline }, pressed && { opacity: 0.8 }]}>
        <Ionicons name="options-outline" size={16} color={EXI.violet} />
        <Text style={{ color: EXI.text, fontSize: 13, fontWeight: '700' }}>{s('x12.more')}</Text>
        <View style={{ flex: 1 }} />
        <MiniStatus icon={chatsOn ? 'shield-checkmark' : 'chatbubbles-outline'} on={chatsOn} label={chatsOn ? s('x12.on') : s('x12.off')} a11y={`${s('x12.chats.title')}: ${chatsOn ? s('x12.on') : s('x12.off')}`} />
        {heySupported && <MiniStatus icon="ear-outline" on={heyOn} label={heyOn ? s('x12.on') : s('x12.off')} a11y={`${s('x12.hey.title')}: ${heyOn ? s('x12.on') : s('x12.off')}`} />}
        <Ionicons name="chevron-down" size={16} color={EXI.faint} />
      </Pressable>
    )
  }

  return (
    <View style={{ gap: 10 }}>
      <Pressable disabled={!collapsible} onPress={() => setOpen(false)} accessibilityRole={collapsible ? 'button' : 'header'} accessibilityState={collapsible ? { expanded: true } : undefined}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2 }}>
        <Text style={{ color: EXI.text, fontSize: 16, fontWeight: '800', flex: 1 }}>{s('x12.more')}</Text>
        {collapsible && <Ionicons name="chevron-up" size={16} color={EXI.faint} />}
      </Pressable>

      {/* A. Exi can read my chats */}
      <OptionCard icon="chatbubbles" tint={EXI.purple} title={s('x12.chats.title')} body={s('x12.chats.body')}
        right={busy === 'chats' ? <ActivityIndicator color={EXI.violet} /> : (
          <Switch value={chatsOn} onValueChange={(v) => { void toggle('chats', v) }} accessibilityLabel={s('x12.chats.title')}
            trackColor={{ true: EXI.purple, false: 'rgba(255,255,255,0.18)' }} thumbColor="#fff" />
        )}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 5, borderRadius: EXI.radius.pill, backgroundColor: chatsOn ? 'rgba(52,211,153,0.12)' : 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: chatsOn ? 'rgba(52,211,153,0.35)' : EXI.hairline }}>
          <Ionicons name={chatsOn ? 'shield-checkmark' : 'eye-off-outline'} size={13} color={chatsOn ? EXI.success : EXI.faint} />
          <Text style={{ color: chatsOn ? '#A7F3D0' : EXI.faint, fontSize: 11.5, fontWeight: '600', flexShrink: 1 }}>{chatsOn ? s('x12.chats.on') : s('x12.chats.off')}</Text>
        </View>
        {error === 'chats' && <Text style={{ color: EXI.danger, fontSize: 12 }}>{s('x12.failed')}</Text>}
      </OptionCard>

      {/* B. Hey Exi - always listening (30 Dec: not offered, see HEY_EXI_OFFERED) */}
      {HEY_EXI_OFFERED && <OptionCard icon="ear" tint={EXI.blue} title={s('x12.hey.title')} body={s('x12.hey.body')}
        badge={heySupported ? <StatusBadge on={heyOn} label={heyOn ? s('x12.on') : s('x12.off')} /> : null}
        right={!heySupported ? null : busy === 'heyExi' ? <ActivityIndicator color={EXI.electric} /> : (
          <Switch value={heyOn} onValueChange={(v) => { void toggle('heyExi', v) }} accessibilityLabel={s('x12.hey.title')}
            trackColor={{ true: EXI.blue, false: 'rgba(255,255,255,0.18)' }} thumbColor="#fff" />
        )}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
          <Ionicons name="phone-portrait-outline" size={13} color={EXI.electric} style={{ marginTop: 2 }} />
          <Text style={{ color: EXI.muted, fontSize: 12, lineHeight: 17, flex: 1 }}>{heySupported ? s('x12.hey.device') : s('x12.hey.unsupported')}</Text>
        </View>
        {pct !== null && <Text style={{ color: EXI.electric, fontSize: 12 }}>{s('x12.hey.setup').replace('{n}', String(pct))}</Text>}
        {heyNeedsMic && busy !== 'heyExi' && (
          <FixRow icon="mic-off-outline" color="#F59E0B" label={s('x12.hey.mic')} action={s('x12.allow')} onPress={() => { void toggle('heyExi', true) }} />
        )}
        {heyOn && !checks.overlay && <FixRow icon="warning-outline" color={EXI.danger} label={x('exi.heyExi.overlay')} onPress={openOverlaySettings} />}
        {heyOn && !checks.battery && <FixRow icon="battery-half-outline" color="#F59E0B" label={x('exi.heyExi.batteryFix')} onPress={requestBatteryExemption} />}
      </OptionCard>}

      <Pressable onPress={onAllSettings} accessibilityRole="button" accessibilityLabel={s('x12.allSettings')} hitSlop={6}
        style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingVertical: 4, paddingHorizontal: 2 }, pressed && { opacity: 0.6 }]}>
        <Ionicons name="settings-outline" size={14} color={EXI.violet} />
        <Text style={{ color: EXI.violet, fontSize: 13, fontWeight: '700' }}>{s('x12.allSettings')}</Text>
        <Ionicons name="chevron-forward" size={14} color={EXI.violet} />
      </Pressable>
    </View>
  )
}

function OptionCard({ icon, tint, title, body, badge, right, children }: { icon: keyof typeof Ionicons.glyphMap; tint: string; title: string; body: string; badge?: React.ReactNode; right: React.ReactNode; children?: React.ReactNode }) {
  // Small phones (< 360 dp): the details use the card's full width instead of lining up under the title.
  const narrow = useWindowDimensions().width < 360
  return (
    <View style={{ borderRadius: EXI.radius.lg, backgroundColor: EXI.surface, borderWidth: 1, borderColor: EXI.hairline, padding: 14, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: tint + '2E', borderWidth: 1, borderColor: tint + '66', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={18} color={tint === EXI.blue ? EXI.electric : EXI.violet} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Text style={{ color: EXI.text, fontSize: 15, fontWeight: '700', flexShrink: 1 }}>{title}</Text>
            {badge}
          </View>
          <Text style={{ color: EXI.muted, fontSize: 12.5, lineHeight: 18 }}>{body}</Text>
        </View>
        {right}
      </View>
      {!!children && <View style={{ gap: 8, paddingLeft: narrow ? 0 : 48 }}>{children}</View>}
    </View>
  )
}

function StatusBadge({ on, label }: { on: boolean; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: EXI.radius.pill, backgroundColor: on ? 'rgba(56,189,248,0.16)' : 'rgba(255,255,255,0.08)' }}>
      <Ionicons name={on ? 'pulse' : 'pause'} size={11} color={on ? EXI.electric : EXI.faint} />
      <Text style={{ color: on ? EXI.electric : EXI.muted, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  )
}

function MiniStatus({ icon, on, label, a11y }: { icon: keyof typeof Ionicons.glyphMap; on: boolean; label: string; a11y: string }) {
  return (
    <View accessible accessibilityLabel={a11y} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 3, borderRadius: EXI.radius.pill, backgroundColor: on ? 'rgba(139,92,246,0.18)' : 'rgba(255,255,255,0.06)' }}>
      <Ionicons name={icon} size={12} color={on ? EXI.violet : EXI.faint} />
      <Text style={{ color: on ? EXI.text : EXI.faint, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  )
}

function FixRow({ icon, color, label, action, onPress }: { icon: keyof typeof Ionicons.glyphMap; color: string; label: string; action?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: EXI.radius.sm, paddingHorizontal: 10, paddingVertical: 8 }, pressed && { opacity: 0.75 }]}>
      <Ionicons name={icon} size={16} color={color} />
      <Text style={{ color: EXI.text, fontSize: 12.5, flex: 1 }}>{label}</Text>
      {action ? <Text style={{ color: EXI.violet, fontSize: 12.5, fontWeight: '700' }}>{action}</Text> : <Ionicons name="chevron-forward" size={14} color={EXI.faint} />}
    </Pressable>
  )
}
