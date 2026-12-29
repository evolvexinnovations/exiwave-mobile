import { useEffect, useState } from 'react'
import { View, Pressable, PanResponder, Animated } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt, Row, AccentButton } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useParT } from '../../core/i18n/extra/parity'
import { formatDuration } from './attachments'
import { holdGesture } from './voiceWave'

/** One mic button is on screen at a time, so its gesture state lives here (not in refs read during render). */
const noop = () => {}
const G: { started: number; done: boolean; cb: { onStart: () => void; onRelease: (ms: number) => void; onLock: () => void; onCancel: () => void } } = {
  started: 0, done: false, cb: { onStart: noop, onRelease: noop, onLock: noop, onCancel: noop }
}

/**
 * WhatsApp-style mic: hold to record and release to send; slide up to lock (hands-free), slide left to
 * cancel. A quick tap starts a locked recording.
 */
export function MicHoldButton({ onStart, onRelease, onLock, onCancel, holding }: {
  onStart: () => void; onRelease: (heldMs: number) => void; onLock: () => void; onCancel: () => void; holding: boolean
}) {
  const t = useTheme()
  const par = useParT()
  const [lift] = useState(() => new Animated.Value(0))
  // The responder is created once; it reads the latest handlers from the module-level gesture state.
  useEffect(() => { G.cb = { onStart, onRelease, onLock, onCancel } }, [onStart, onRelease, onLock, onCancel])
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { G.started = Date.now(); G.done = false; G.cb.onStart() },
    onPanResponderMove: (_, g) => {
      if (G.done) return
      lift.setValue(Math.min(0, g.dy))
      const r = holdGesture(g.dx, g.dy)
      if (r) { G.done = true; lift.setValue(0); if (r === 'lock') G.cb.onLock(); else G.cb.onCancel() }
    },
    onPanResponderRelease: () => { lift.setValue(0); if (!G.done) { G.done = true; G.cb.onRelease(Date.now() - G.started) } },
    onPanResponderTerminate: () => { lift.setValue(0); if (!G.done) { G.done = true; G.cb.onCancel() } }
  }))
  return (
    <View collapsable={false}>
      {holding && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', bottom: 58, left: 4, width: 40, paddingVertical: 10, borderRadius: 20, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border, alignItems: 'center', gap: 4, transform: [{ translateY: lift }] }}>
          <Ionicons name="lock-closed-outline" size={18} color={t.colors.textMuted} />
          <Ionicons name="chevron-up" size={16} color={t.colors.textFaint} />
        </Animated.View>
      )}
      <Animated.View {...pan.panHandlers} accessible accessibilityRole="button" accessibilityLabel={par('par.vn.hold')} style={{ transform: [{ translateY: lift }, { scale: holding ? 1.25 : 1 }] }}>
        <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="mic" size={22} color="#fff" />
        </LinearGradient>
      </Animated.View>
    </View>
  )
}

/** Live bars from the last ~4 s of mic levels. */
export function LiveWave({ levels, color }: { levels: number[]; color: string }) {
  const bars = levels.slice(-36)
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2, height: 28, overflow: 'hidden' }}>
      {bars.map((l, i) => <View key={i} style={{ width: 3, height: Math.round(3 + l * 24), borderRadius: 2, backgroundColor: color }} />)}
    </View>
  )
}

/** Holding: "‹ Slide to cancel" with the timer and a pulsing red dot. */
export function HoldStrip({ secs }: { secs: number }) {
  const t = useTheme()
  const par = useParT()
  return (
    <Row style={{ flex: 1, gap: 10, alignItems: 'center', backgroundColor: t.colors.surface, borderRadius: 24, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: 16, height: 48 }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.colors.danger }} />
      <Txt weight="700">{formatDuration(secs * 1000)}</Txt>
      <Txt muted size="sm" style={{ flex: 1, textAlign: 'right' }}>‹ {par('par.vn.slideCancel')}</Txt>
    </Row>
  )
}

/** Locked (hands-free) recording: delete · live wave + timer · pause/resume · stop to preview · send. */
export function LockedBar({ secs, levels, paused, onDelete, onPause, onStop, onSend }: { secs: number; levels: number[]; paused: boolean; onDelete: () => void; onPause: () => void; onStop: () => void; onSend: () => void }) {
  const t = useTheme()
  const par = useParT()
  return (
    <View style={{ paddingHorizontal: t.spacing.md, paddingVertical: t.spacing.sm, gap: 8, borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.glass }}>
      <Row style={{ gap: 10, alignItems: 'center', paddingHorizontal: 6 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: paused ? t.colors.textFaint : t.colors.danger }} />
        <Txt weight="700">{formatDuration(secs * 1000)}</Txt>
        <LiveWave levels={levels} color={t.colors.primary} />
      </Row>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Pressable onPress={onDelete} hitSlop={8} accessibilityRole="button" accessibilityLabel={par('par.a11y.cancelRecording')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="trash-outline" size={22} color={t.colors.danger} />
        </Pressable>
        <Pressable onPress={onPause} hitSlop={8} accessibilityRole="button" accessibilityLabel={par(paused ? 'par.vn.resume' : 'par.vn.pause')} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: t.colors.danger, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={paused ? 'mic' : 'pause'} size={20} color={t.colors.danger} />
        </Pressable>
        <Pressable onPress={onStop} hitSlop={8} accessibilityRole="button" accessibilityLabel={par('par.vn.preview')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="stop-circle-outline" size={26} color={t.colors.textMuted} />
        </Pressable>
        <AccentButton name="send" size={48} iconSize={20} onPress={onSend} label={par('par.send')} />
      </Row>
    </View>
  )
}

/** Listen before sending; optionally make it a view-once voice message. */
export function PreviewBar({ uri, durationMs, wave, once, onToggleOnce, onDelete, onSend }: { uri: string; durationMs: number; wave: number[]; once: boolean; onToggleOnce: () => void; onDelete: () => void; onSend: () => void }) {
  const t = useTheme()
  const par = useParT()
  const player = useAudioPlayer(uri)
  const st = useAudioPlayerStatus(player)
  const progress = st.duration > 0 ? st.currentTime / st.duration : 0
  const bars = wave.length ? wave : Array.from({ length: 28 }, () => 0.3)
  function toggle() {
    if (st.playing) { player.pause(); return }
    if (st.didJustFinish || (st.duration > 0 && st.currentTime >= st.duration)) player.seekTo(0)
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {}).finally(() => player.play())
  }
  return (
    <View style={{ paddingHorizontal: t.spacing.md, paddingVertical: t.spacing.sm, gap: 8, borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.glass }}>
      <Row style={{ gap: 10, alignItems: 'center', backgroundColor: t.colors.surface, borderRadius: 24, paddingHorizontal: 10, height: 48 }}>
        <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={par(st.playing ? 'par.a11y.pause' : 'par.a11y.play')} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={st.playing ? 'pause' : 'play'} size={17} color={t.colors.primary} />
        </Pressable>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2, height: 26 }}>
          {bars.map((b, i) => <View key={i} style={{ flex: 1, height: Math.round(4 + b * 20), borderRadius: 2, backgroundColor: i / bars.length <= progress ? t.colors.primary : t.colors.textFaint }} />)}
        </View>
        <Txt size="xs" muted>{formatDuration(st.playing ? st.currentTime * 1000 : durationMs)}</Txt>
      </Row>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Pressable onPress={onDelete} hitSlop={8} accessibilityRole="button" accessibilityLabel={par('par.a11y.cancelRecording')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="trash-outline" size={22} color={t.colors.danger} />
        </Pressable>
        <Pressable onPress={onToggleOnce} accessibilityRole="switch" accessibilityState={{ checked: once }} accessibilityLabel={par('par.vn.once')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 18, backgroundColor: once ? t.colors.primary : t.colors.surfaceAlt }}>
          <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: once ? '#fff' : t.colors.textMuted, alignItems: 'center', justifyContent: 'center' }}><Txt style={{ fontSize: 11, lineHeight: 14 }} weight="800" color={once ? '#fff' : t.colors.textMuted}>1</Txt></View>
          <Txt size="sm" weight="700" color={once ? '#fff' : t.colors.textMuted}>{par('par.vn.once')}</Txt>
        </Pressable>
        <AccentButton name="send" size={48} iconSize={20} onPress={onSend} label={par('par.send')} />
      </Row>
    </View>
  )
}
