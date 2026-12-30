import { useEffect, useRef, useState } from 'react'
import { ExiCalls } from '../../../modules/exi-calls'
import { View, ScrollView, Pressable, Switch, Vibration, Modal, Platform, ToastAndroid } from 'react-native'
import { useT1229 } from '../../core/i18n/extra/tester1229'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import { Screen, Txt, Row, Header, Divider } from '../../ui/components'
import { PeerAvatar, GroupAvatar } from '../../ui/PhotoAvatar'
import { useTheme, BRAND } from '../../ui/theme'
import { useRConT, type RConKey } from '../../core/i18n/extra/r1123Contacts'
import { useNotif1215T } from '../../core/i18n/extra/notif1215'
import { useContactNotify } from '../../features/contacts/contactNotify'
import { CALL_TONES, DEFAULT_NOTIFY, MSG_TONES } from '../../features/contacts/contactNotifyModel'

/**
 * Per-contact / per-group notifications (row 50, 23 Nov; redesigned 15 Dec from the owner's mockup, tester TC10):
 * who it is, the notification tone and the caller tone (each a dropdown with "Play tone"), Vibrate, and a reminder
 * that all of it applies to this chat only. Route params: id, name, number (optional), kind ('direct' | 'group').
 * Mute is not here: it lives on the chat list (long-press a chat), as the owner decided on 12 Dec.
 */
const SOUNDS = {
  personal: require('../../../assets/sounds/personal.wav'),
  group: require('../../../assets/sounds/group.wav'),
  community: require('../../../assets/sounds/community.wav'),
  soft: require('../../../assets/sounds/received.wav'),
  ring: require('../../../assets/sounds/ringtone.wav'),
  /** 29 Dec (tester row 66): "Phone's ringtone" previews the phone's own default ringtone (native only). */
  sysring: require('../../../assets/sounds/ringtone.wav')
}
/** Which bundled sound previews a choice (null = nothing to play: silent, or the phone's own ringtone). */
export function previewSoundFor(kind: 'tone' | 'ring', value: string, chat: 'direct' | 'group'): keyof typeof SOUNDS | null {
  if (kind === 'ring') return value === 'exiwave' ? 'ring' : value === 'default' ? 'sysring' : null
  if (value === 'none') return null
  if (value === 'default') return chat === 'group' ? 'group' : 'personal'
  return value in SOUNDS ? (value as keyof typeof SOUNDS) : null
}

/**
 * One preview at a time; `playing` says which (so its button shows Stop).
 * 28 Dec (tester row 30: "selecting a notification tone plays no preview"): a brand-new player was made at the tap
 * and played before its sound had loaded, then thrown away 2.5 s later — on phones where loading takes a moment
 * nothing was heard. Now, like the chat tones (which do play): the players are loaded when the screen opens and
 * reused, and a tone that isn't loaded yet starts as soon as it is.
 */
function usePreview(silentHint: string) {
  const pool = useRef<Partial<Record<keyof typeof SOUNDS, AudioPlayer>>>({})
  const current = useRef<AudioPlayer | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const waiting = useRef<{ remove: () => void } | null>(null)
  const [playing, setPlaying] = useState<'tone' | 'ring' | null>(null)
  const playerFor = (sound: keyof typeof SOUNDS): AudioPlayer | null => {
    try { return pool.current[sound] ?? (pool.current[sound] = createAudioPlayer(SOUNDS[sound])) } catch { return null }
  }
  const stop = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    waiting.current?.remove(); waiting.current = null
    try { current.current?.pause() } catch { /* gone */ }
    current.current = null
    setPlaying(null)
    try { ExiCalls.stopPreviewSound?.() } catch { /* older build */ }
  }
  useEffect(() => {
    // Load every preview up front, so the first tap already has a sound ready.
    for (const k of Object.keys(SOUNDS) as (keyof typeof SOUNDS)[]) playerFor(k)
    const all = pool.current
    return () => {
      if (timer.current) clearTimeout(timer.current)
      waiting.current?.remove()
      for (const p of Object.values(all)) { try { p?.remove() } catch { /* gone */ } }
    }
  }, [])
  const play = (which: 'tone' | 'ring', sound: keyof typeof SOUNDS | null) => {
    stop()
    if (!sound) return
    // 29 Dec (tester row 40): the bundled tones play on the notification / ringtone volume (the real alert's), not the
    // media volume that is often at zero. The soft chime isn't a notification sound file: it stays on expo-audio.
    const raw = sound === 'ring' ? 'ringtone' : sound === 'sysring' ? 'system_ringtone' : sound === 'soft' ? null : sound
    const ringing = sound === 'ring' || sound === 'sysring'
    if (Platform.OS === 'android' && raw && ExiCalls.previewSound?.(raw, ringing) === true) {
      setPlaying(which)
      // 29 Dec (tester rows 65–67): a phone on silent / vibrate still plays the preview you asked for (at media
      // volume, natively) — say so, since the real notifications will stay quiet.
      try { const m = ExiCalls.ringerMode?.(); if (m === 'silent' || m === 'vibrate') ToastAndroid.show(silentHint, ToastAndroid.SHORT) } catch { /* older build */ }
      timer.current = setTimeout(() => { try { ExiCalls.stopPreviewSound?.() } catch { /* gone */ } setPlaying(null) }, ringing ? 5000 : 2500)
      return
    }
    if (sound === 'sysring') { setPlaying(null); return }
    const p = playerFor(sound)
    if (!p) return
    current.current = p
    setPlaying(which)
    const start = () => {
      if (current.current !== p) return
      try { void p.seekTo(0); p.play() } catch { setPlaying(null); return }
      // A ringtone loops long: 4 seconds is enough to hear it.
      timer.current = setTimeout(stop, sound === 'ring' ? 4000 : 2500)
    }
    void setAudioModeAsync({ playsInSilentMode: true }).catch(() => {}).finally(() => {
      if (p.isLoaded) { start(); return }
      // Not loaded yet: start the moment it is (or after 1.5 s at the latest).
      let done = false
      const go = () => { if (done) return; done = true; waiting.current?.remove(); waiting.current = null; start() }
      const sub = p.addListener('playbackStatusUpdate', (st) => { if (st.isLoaded) go() })
      const t = setTimeout(go, 1500)
      waiting.current = { remove: () => { done = true; sub.remove(); clearTimeout(t) } }
    })
  }
  return { playing, play, stop }
}

export default function ContactNotifications() {
  const t = useTheme()
  const rc = useRConT()
  const n = useNotif1215T()
  const router = useRouter()
  const { id, name, number, kind } = useLocalSearchParams<{ id: string; name?: string; number?: string; kind?: 'direct' | 'group' }>()
  const group = kind === 'group'
  const key = `${group ? 'group' : 'direct'}:${id}`
  const s = useContactNotify((st) => st.byKey[key]) ?? DEFAULT_NOTIFY
  const setNotify = useContactNotify((st) => st.set)
  const t9 = useT1229()
  const preview = usePreview(t9('nt.silentHint'))
  const [picking, setPicking] = useState<'tone' | 'ring' | null>(null)
  const chat: 'direct' | 'group' = group ? 'group' : 'direct'
  const who = name || '…'
  const toneLabel = (v: string) => rc(`rcon.tone.${v}` as RConKey)
  const ringLabel = (v: string) => rc(`rcon.ring.${v}` as RConKey)
  const vibrating = s.vibrate !== 'off'

  const card = { borderRadius: 22, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.card, overflow: 'hidden' as const }

  return (
    <Screen>
      <Header title={rc('rcon.nt.title')} onBack={() => { preview.stop(); router.back() }} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 14, paddingBottom: t.spacing.xl * 2 }}>
        {/* Who these settings are for */}
        <View style={[card, { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16 }]}>
          {group ? <GroupAvatar groupId={id!} size={64} /> : <PeerAvatar name={who} id={id!} size={64} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt weight="800" size="lg" numberOfLines={1}>{who}</Txt>
            {!!number && <Txt muted numberOfLines={1}>{number}</Txt>}
          </View>
        </View>

        {/* Notification tone + Caller tone */}
        <View style={[card, { paddingVertical: 6 }]}>
          <ToneSection icon="notifications" title={n('nt15.msgTitle')} hint={n(group ? 'nt15.msgHintGroup' : 'nt15.msgHint')}
            value={toneLabel(s.tone)} onOpen={() => setPicking('tone')}
            canPlay={!!previewSoundFor('tone', s.tone, chat)} playing={preview.playing === 'tone'} playLabel={n('nt15.play')} stopLabel={n('nt15.stop')}
            onPlay={() => (preview.playing === 'tone' ? preview.stop() : preview.play('tone', previewSoundFor('tone', s.tone, chat)))} />
          {!group && <>
            <View style={{ marginHorizontal: 16 }}><Divider /></View>
            <ToneSection icon="call" title={n('nt15.callTitle')} hint={n('nt15.callHint')}
              value={ringLabel(s.ringtone)} onOpen={() => setPicking('ring')}
              // Owner's mockup (29 Dec): "Phone's ringtone" shows "Plays your phone's own ringtone" instead of Play (it still plays when picked).
              canPlay={s.ringtone !== 'default' && !!previewSoundFor('ring', s.ringtone, chat)} playing={preview.playing === 'ring'} playLabel={n('nt15.play')} stopLabel={n('nt15.stop')}
              noPreviewNote={s.ringtone === 'default' ? n('nt15.noPreview') : undefined}
              onPlay={() => (preview.playing === 'ring' ? preview.stop() : preview.play('ring', previewSoundFor('ring', s.ringtone, chat)))} />
          </>}
        </View>

        {/* Vibrate */}
        <Pressable onPress={() => { const on = !vibrating; setNotify(key, { vibrate: on ? 'default' : 'off' }); if (on) Vibration.vibrate([0, 250, 150, 250]) }}
          accessibilityRole="switch" accessibilityState={{ checked: vibrating }} style={[card, { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16 }]}>
          <Ionicons name="volume-high" size={28} color={BRAND.purple} />
          <View style={{ flex: 1 }}>
            <Txt weight="800" size="lg">{n('nt15.vibrate')}</Txt>
            <Txt muted size="sm">{n(group ? 'nt15.vibrateHintGroup' : 'nt15.vibrateHint')}</Txt>
          </View>
          <Switch accessibilityLabel={n('nt15.vibrate')} value={vibrating} onValueChange={(on) => { setNotify(key, { vibrate: on ? 'default' : 'off' }); if (on) Vibration.vibrate([0, 250, 150, 250]) }}
            trackColor={{ true: BRAND.purple }} thumbColor="#fff" />
        </Pressable>

        {/* Only this chat */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 22, borderWidth: 1.5, borderColor: BRAND.purple, backgroundColor: 'rgba(139,92,246,0.14)' }}>
          <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: '#06B6D4', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="checkmark" size={20} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Txt weight="800">{n(group ? 'nt15.onlyGroup' : 'nt15.only')}</Txt>
            <Txt size="sm" muted>{n('nt15.onlyHint', { name: who })}</Txt>
          </View>
        </View>

        {/* 29 Dec (tester row 68): Reset to default is a real button, not an underlined link. */}
        {/* Owner's mockup (29 Dec): a solid purple pill with a white refresh icon. */}
        <Pressable onPress={() => { preview.stop(); useContactNotify.getState().reset(key) }} accessibilityRole="button" accessibilityLabel={rc('rcon.nt.reset')}
          style={({ pressed }) => [{ alignSelf: 'center', minWidth: '60%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 52, paddingHorizontal: 28, borderRadius: 26, backgroundColor: BRAND.purple, marginTop: 10, shadowColor: BRAND.purple, shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 5 }, pressed && { opacity: 0.85 }]}>
          <Ionicons name="refresh" size={22} color="#fff" />
          <Txt weight="800" color="#fff">{rc('rcon.nt.reset')}</Txt>
        </Pressable>
      </ScrollView>

      <TonePicker visible={picking === 'tone'} title={n('nt15.msgTitle')} options={MSG_TONES} value={s.tone} label={toneLabel}
        onPick={(v) => { setNotify(key, { tone: v }); preview.play('tone', previewSoundFor('tone', v, chat)) }}
        onClose={() => { setPicking(null); preview.stop() }} />
      <TonePicker visible={picking === 'ring'} title={n('nt15.callTitle')} options={CALL_TONES} value={s.ringtone} label={ringLabel}
        onPick={(v) => { setNotify(key, { ringtone: v }); preview.play('ring', previewSoundFor('ring', v, chat)) }}
        onClose={() => { setPicking(null); preview.stop() }} />
    </Screen>
  )
}

function ToneSection({ icon, title, hint, value, onOpen, canPlay, playing, playLabel, stopLabel, onPlay, noPreviewNote }: {
  icon: keyof typeof Ionicons.glyphMap; title: string; hint: string; value: string; onOpen: () => void
  canPlay: boolean; playing: boolean; playLabel: string; stopLabel: string; onPlay: () => void; noPreviewNote?: string
}) {
  const t = useTheme()
  return (
    <View style={{ padding: 16, gap: 12 }}>
      <Row gap={16} style={{ alignItems: 'flex-start' }}>
        <Ionicons name={icon} size={30} color={BRAND.purple} />
        <View style={{ flex: 1 }}>
          <Txt weight="800" size="lg">{title}</Txt>
          <Txt muted size="sm">{hint}</Txt>
        </View>
      </Row>
      {/* The dropdown */}
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${title}: ${value}`}
        style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 10, height: 56, borderRadius: 28, borderWidth: 1.5, borderColor: BRAND.purple, backgroundColor: t.colors.surface }, pressed && { opacity: 0.8 }]}>
        <Ionicons name="musical-notes-outline" size={22} color={t.colors.text} />
        <Txt weight="700" style={{ flex: 1 }} numberOfLines={1}>{value}</Txt>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-down" size={20} color={t.colors.text} />
        </View>
      </Pressable>
      {/* Play tone */}
      {canPlay ? (
        <Pressable onPress={onPlay} accessibilityRole="button" accessibilityLabel={playing ? stopLabel : playLabel} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 4, paddingRight: 8 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: BRAND.purple, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={playing ? 'stop' : 'play'} size={20} color="#fff" style={playing ? undefined : { marginLeft: 3 }} />
          </View>
          <Txt weight="700" style={{ flex: 1 }}>{playing ? stopLabel : playLabel}</Txt>
          <ToneWave active={playing} color={BRAND.purple} />
        </Pressable>
      ) : noPreviewNote ? <Txt size="sm" faint style={{ paddingLeft: 4 }}>{noPreviewNote}</Txt> : null}
    </View>
  )
}

/** The little sound wave beside "Play tone" (owner's mockup): faint at rest, full and moving while it plays. */
const WAVE = [6, 12, 18, 10, 22, 14, 8, 16, 20, 12, 7]
function ToneWave({ active, color }: { active: boolean; color: string }) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setTick((n) => n + 1), 140)
    return () => clearInterval(id)
  }, [active])
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 26 }}>
      {WAVE.map((h, i) => {
        const hh = active ? 6 + ((h * 7 + (tick + i) * 5) % 20) : h
        return <View key={i} style={{ width: 3, height: hh, borderRadius: 2, backgroundColor: color, opacity: active ? 0.9 : 0.35 }} />
      })}
    </View>
  )
}

/** Bottom sheet listing the tones; tapping one picks it and plays it. */
function TonePicker<T extends string>({ visible, title, options, value, label, onPick, onClose }: {
  visible: boolean; title: string; options: T[]; value: T; label: (v: T) => string; onPick: (v: T) => void; onClose: () => void
}) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} onPress={onClose} accessibilityRole="button" />
      <View style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 8, paddingBottom: insets.bottom + 12 }}>
        <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginBottom: 10 }} />
        <Txt weight="800" size="lg" style={{ paddingHorizontal: 20, paddingBottom: 8 }}>{title}</Txt>
        {options.map((o) => (
          <Pressable key={o} onPress={() => onPick(o)} accessibilityRole="radio" accessibilityState={{ selected: o === value }}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <Ionicons name={o === value ? 'radio-button-on' : 'radio-button-off'} size={22} color={o === value ? BRAND.purple : t.colors.textFaint} />
            <Txt weight={o === value ? '800' : '500'} style={{ flex: 1 }}>{label(o)}</Txt>
          </Pressable>
        ))}
        <Pressable onPress={onClose} accessibilityRole="button" style={{ marginTop: 6, marginHorizontal: 20, height: 48, borderRadius: 24, backgroundColor: BRAND.purple, alignItems: 'center', justifyContent: 'center' }}>
          <Txt weight="800" color="#fff">OK</Txt>
        </Pressable>
      </View>
    </Modal>
  )
}
