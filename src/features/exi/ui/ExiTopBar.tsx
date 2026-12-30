import { useState } from 'react'
import { View, Pressable, Modal, Text } from 'react-native'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Orb, type OrbMood } from './Orb'
import { EXI } from './exiTheme'
import { useExi1212T } from '../../../core/i18n/extra/exi1212'

/**
 * 12 Dec (owner): compact Exi Assistant header - optional back arrow, the orb in a glowing ring, "Exi Assistant ✦",
 * "Your Personal AI Assistant", a state dot, and the ⋯ menu with exactly two actions:
 *   Clear this prompt - the selected question + answer (or your latest one); Clear chat - the whole conversation.
 * Both only ask for confirmation here; the screen does the clearing.
 */
export type TopBarState = 'ready' | 'listening' | 'thinking' | 'speaking' | 'waiting' | 'failed'

export interface TopBarMenu {
  /** null = nothing to clear. */
  prompt: { sub: string } | null
  chat: boolean
  onClearPrompt: () => void
  onClearChat: () => void
}

export function ExiTopBar({ state, stateLabel, onBack, menu, selection, extra, usage }: {
  state: TopBarState
  stateLabel: string
  onBack?: () => void
  menu: TopBarMenu
  /** A prompt is selected: the subtitle says so and the ⋯ button gets a dot. */
  selection?: { label: string; onClear: () => void } | null
  /** e.g. the Done chip of a "Hey Exi" session. */
  extra?: React.ReactNode
  /** 28 Dec: today's questions - "8/20 today" (reached = the daily limit is used up, shown in amber). */
  usage?: { label: string; reached: boolean } | null
}) {
  const s = useExi1212T()
  const insets = useSafeAreaInsets()
  const [open, setOpen] = useState(false)
  const dot: Record<TopBarState, string> = { ready: EXI.success, listening: EXI.electric, thinking: EXI.violet, speaking: EXI.purple, waiting: '#F59E0B', failed: EXI.danger }
  const mood: OrbMood = state === 'thinking' ? 'thinking' : state === 'listening' ? 'listening' : state === 'speaking' ? 'speaking' : 'idle'
  const pick = (fn: () => void) => { setOpen(false); setTimeout(fn, 120) } // let the menu close before the dialog opens
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10, gap: 10, minHeight: 58 }}>
      {onBack && (
        <Pressable onPress={onBack} hitSlop={8} accessibilityRole="button" accessibilityLabel={s('x12.back')}
          style={({ pressed }) => [{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
          <Ionicons name="arrow-back" size={22} color={EXI.text} />
        </Pressable>
      )}
      <View style={{ width: 42, height: 42, borderRadius: 21, borderWidth: 1.5, borderColor: EXI.borderStrong, alignItems: 'center', justifyContent: 'center', shadowColor: EXI.violet, shadowOpacity: 0.7, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6, backgroundColor: 'rgba(20,24,64,0.9)' }}>
        <Orb size={30} mood={mood} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }} accessible={!selection} accessibilityRole="header" accessibilityLabel={`${s('x12.title')}, ${stateLabel}`}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={1} style={{ color: EXI.text, fontSize: 18, fontWeight: '800', letterSpacing: -0.3, flexShrink: 1 }}>{s('x12.title')}</Text>
          <Ionicons name="sparkles" size={15} color={EXI.violet} />
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dot[state] }} />
        </View>
        {selection
          ? (
            <Pressable onPress={selection.onClear} hitSlop={6} accessibilityRole="button" accessibilityLabel={s('x12.deselect')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text numberOfLines={1} style={{ color: EXI.electric, fontSize: 12, fontWeight: '600', flexShrink: 1 }}>{selection.label}</Text>
              <Ionicons name="close-circle" size={13} color={EXI.electric} />
            </Pressable>
          )
          : usage
            ? <Text numberOfLines={1} style={{ color: usage.reached ? '#F59E0B' : EXI.muted, fontSize: 12 }}>{usage.reached ? usage.label : `${s('x12.subtitle')} · ${usage.label}`}</Text>
            : <Text numberOfLines={1} style={{ color: EXI.muted, fontSize: 12 }}>{s('x12.subtitle')}</Text>}
      </View>
      {extra}
      <Pressable onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={s('x12.menu')} accessibilityState={{ expanded: open }}
        style={({ pressed }) => [{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: EXI.hairline }, pressed && { opacity: 0.7 }]}>
        <Ionicons name="ellipsis-horizontal" size={18} color={EXI.text} />
        {!!selection && <View style={{ position: 'absolute', top: 5, right: 5, width: 8, height: 8, borderRadius: 4, backgroundColor: EXI.electric }} />}
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(2,3,12,0.35)' }} onPress={() => setOpen(false)} accessibilityLabel={s('x12.cancel')}>
          <View style={{ position: 'absolute', top: insets.top + 54, right: 12, minWidth: 236, maxWidth: 300, borderRadius: EXI.radius.md, backgroundColor: EXI.surfaceRaised, borderWidth: 1, borderColor: EXI.border, paddingVertical: 6, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 12 }}>
            <MenuItem icon={<Ionicons name="trash-outline" size={18} color={menu.prompt ? EXI.text : EXI.faint} />}
              title={s('x12.clearPrompt')} sub={menu.prompt ? menu.prompt.sub : s('x12.nothing')} disabled={!menu.prompt}
              onPress={() => pick(menu.onClearPrompt)} />
            <View style={{ height: 1, backgroundColor: EXI.hairline, marginHorizontal: 12 }} />
            <MenuItem icon={<MaterialCommunityIcons name="broom" size={19} color={menu.chat ? EXI.danger : EXI.faint} />}
              title={s('x12.clearChat')} sub={menu.chat ? s('x12.clearChat.sub') : s('x12.nothing')} disabled={!menu.chat} danger
              onPress={() => pick(menu.onClearChat)} />
          </View>
        </Pressable>
      </Modal>
    </View>
  )
}

function MenuItem({ icon, title, sub, onPress, disabled, danger }: { icon: React.ReactNode; title: string; sub?: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="menuitem" accessibilityLabel={title} accessibilityHint={sub} accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 48 }, pressed && { backgroundColor: 'rgba(139,92,246,0.14)' }]}>
      <View style={{ width: 22, alignItems: 'center' }}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: disabled ? EXI.faint : danger ? '#FFB3C1' : EXI.text, fontSize: 15, fontWeight: '600' }}>{title}</Text>
        {!!sub && <Text numberOfLines={2} style={{ color: EXI.faint, fontSize: 12, marginTop: 1 }}>{sub}</Text>}
      </View>
    </Pressable>
  )
}
