import { useEffect, useRef, useState } from 'react'
import { View, Pressable, PanResponder, type LayoutChangeEvent } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio'
import { Txt } from '../../ui/components'
import { useStatusVoice1215T } from '../../core/i18n/extra/statusVoice1215'
import { nextSpeed, speedLabel, clock, seekTarget } from './voicePreviewModel'

/**
 * 15 Dec (tester TC7): after recording a voice status, listen before posting — play / pause, a seek bar you can tap
 * or drag, the time, 1× / 1.5× / 2× speed — then "Record again" or "Use this recording". The waveform fills as it
 * plays. Drawn on the voice status's colour background, so everything is white on translucent.
 */
export function VoiceStatusPreview({ uri, durationMs, wave, accent, onAgain, onUse, used }: {
  uri: string; durationMs: number; wave: number[]; accent: string; onAgain: () => void; onUse: () => void; used: boolean
}) {
  const v = useStatusVoice1215T()
  const player = useAudioPlayer(uri)
  const st = useAudioPlayerStatus(player)
  const [speed, setSpeed] = useState(1)
  const total = st.duration > 0 ? st.duration : durationMs / 1000
  const at = Math.min(total, st.currentTime || 0)
  const progress = total > 0 ? at / total : 0
  const bars = wave.length ? wave : Array.from({ length: 36 }, (_, i) => 0.25 + 0.5 * Math.abs(Math.sin(i * 0.7)))
  const width = useRef(0)
  const [dragAt, setDragAt] = useState<number | null>(null)
  // Stop when leaving (posting, recording again, closing).
  useEffect(() => () => { try { player.pause() } catch { /* released */ } }, [player])

  function toggle() {
    if (st.playing) { player.pause(); return }
    if (st.didJustFinish || (total > 0 && at >= total - 0.05)) void player.seekTo(0)
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {}).finally(() => player.play())
  }
  function changeSpeed() {
    const s = nextSpeed(speed)
    setSpeed(s)
    try { player.setPlaybackRate(s, 'high') } catch { try { player.playbackRate = s } catch { /* older engine */ } }
  }
  const seekTo = (x: number) => { const s = seekTarget(x, width.current, total); void player.seekTo(s); return s }
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => setDragAt(seekTarget(e.nativeEvent.locationX, width.current, total)),
    onPanResponderMove: (e) => setDragAt(seekTarget(e.nativeEvent.locationX, width.current, total)),
    onPanResponderRelease: (e) => { seekTo(e.nativeEvent.locationX); setDragAt(null) },
    onPanResponderTerminate: () => setDragAt(null)
  }))
  const shown = dragAt ?? at
  const shownProgress = total > 0 ? shown / total : progress

  return (
    <View style={{ alignSelf: 'stretch', alignItems: 'center', gap: 18 }}>
      {/* The waveform, filling as it plays. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, height: 72, alignSelf: 'stretch' }} accessible={false}>
        {bars.map((b, i) => (
          <View key={i} style={{ flex: 1, maxWidth: 6, height: Math.round(8 + Math.min(1, b > 1 ? b / 31 : b) * 64), borderRadius: 3,
            backgroundColor: i / bars.length <= shownProgress ? '#fff' : 'rgba(255,255,255,0.45)' }} />
        ))}
      </View>
      <Txt color="#fff" weight="800" size="xl">{clock(total)}</Txt>

      {/* Player: play/pause · time · seek bar · total · speed */}
      <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, height: 64, borderRadius: 32,
        backgroundColor: 'rgba(0,0,0,0.28)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)' }}>
        <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={st.playing ? v('sv15.pause') : v('sv15.play')} hitSlop={6}
          style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
          <Ionicons name={st.playing ? 'pause' : 'play'} size={22} color={accent} style={st.playing ? undefined : { marginLeft: 3 }} />
        </Pressable>
        <Txt size="sm" weight="700" color="#fff" style={{ fontVariant: ['tabular-nums'] }}>{clock(shown)}</Txt>
        <View onLayout={(e: LayoutChangeEvent) => { width.current = e.nativeEvent.layout.width }} {...pan.panHandlers}
          accessible accessibilityRole="adjustable" accessibilityLabel={v('sv15.seek')} accessibilityValue={{ min: 0, max: Math.round(total), now: Math.round(shown) }}
          onAccessibilityAction={(e) => { const d = e.nativeEvent.actionName === 'increment' ? 5 : -5; void player.seekTo(Math.min(total, Math.max(0, at + d))) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          style={{ flex: 1, height: 36, justifyContent: 'center' }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)' }}>
            <View style={{ width: `${Math.round(shownProgress * 1000) / 10}%`, height: 4, borderRadius: 2, backgroundColor: '#fff' }} />
          </View>
          <View style={{ position: 'absolute', left: `${Math.round(shownProgress * 1000) / 10}%`, marginLeft: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff' }} />
        </View>
        <Txt size="sm" weight="700" color="rgba(255,255,255,0.85)" style={{ fontVariant: ['tabular-nums'] }}>{clock(total)}</Txt>
        <Pressable onPress={changeSpeed} accessibilityRole="button" accessibilityLabel={v('sv15.speed', { x: speedLabel(speed) })} hitSlop={6}
          style={({ pressed }) => [{ minWidth: 50, height: 34, paddingHorizontal: 8, borderRadius: 17, borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
          <Txt size="sm" weight="800" color="#fff">{speedLabel(speed)}</Txt>
        </Pressable>
      </View>

      {used ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="checkmark-circle" size={20} color="#fff" />
          <Txt color="#fff" weight="700" style={{ flexShrink: 1 }}>{v('sv15.ready')}</Txt>
        </View>
      ) : null}
      <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 12 }}>
        <Pressable onPress={() => { try { player.pause() } catch { /* none */ } onAgain() }} accessibilityRole="button"
          style={({ pressed }) => [{ flex: 1, height: 52, borderRadius: 26, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.7)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, pressed && { opacity: 0.75 }]}>
          <Ionicons name="refresh" size={19} color="#fff" />
          <Txt color="#fff" weight="800" numberOfLines={1}>{v('sv15.again')}</Txt>
        </Pressable>
        {!used && (
          <Pressable onPress={() => { try { player.pause() } catch { /* none */ } onUse() }} accessibilityRole="button"
            style={({ pressed }) => [{ flex: 1.2, height: 52, borderRadius: 26, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, pressed && { opacity: 0.85 }]}>
            <Ionicons name="checkmark" size={20} color={accent} />
            <Txt color={accent} weight="800" numberOfLines={1}>{v('sv15.use')}</Txt>
          </Pressable>
        )}
      </View>
    </View>
  )
}
