import { useEffect, useRef, useState } from 'react'
import { View, ScrollView, Pressable, Switch, Vibration, Modal } from 'react-native'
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
  ring: require('../../../assets/sounds/ringtone.wav')
}
/** Which bundled sound previews a choice (null = nothing to play: silent, or the phone's own ringtone). */
export function previewSoundFor(kind: 'tone' | 'ring', value: string, chat: 'direct' | 'group'): keyof typeof SOUNDS | null {
  if (kind === 'ring') return value === 'exiwave' ? 'ring' : null
  if (value === 'none') return null
  if (value === 'default') return chat === 'group' ? 'group' : 'personal'
  return value in SOUNDS ? (value as keyof typeof SOUNDS) : null
}

/** One preview at a time; `playing` says which (so its button shows Stop). */
function usePreview() {
  const player = useRef<AudioPlayer | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [playing, setPlaying] = useState<'tone' | 'ring' | null>(null)
  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    try { player.current?.remove() } catch { /* gone */ }
    player.current = null
    setPlaying(null)
  }
  useEffect(() => stop, [])
  const play = (which: 'tone' | 'ring', sound: keyof typeof SOUNDS | null) => {
    stop()
    if (!sound) return
    setPlaying(which)
    void setAudioModeAsync({ playsInSilentMode: true }).catch(() => {}).finally(() => {
      try {
        const p = createAudioPlayer(SOUNDS[sound])
        player.current = p
        p.play()
        // A ringtone loops long: 4 seconds is enough to hear it.
        timer.current = setTimeout(stop, sound === 'ring' ? 4000 : 2500)
      } catch { setPlaying(null) }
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
  const preview = usePreview()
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
              canPlay={!!previewSoundFor('ring', s.ringtone, chat)} playing={preview.playing === 'ring'} playLabel={n('nt15.play')} stopLabel={n('nt15.stop')}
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

        <Pressable onPress={() => { preview.stop(); useContactNotify.getState().reset(key) }} accessibilityRole="button" style={{ alignSelf: 'center', paddingVertical: 8 }}>
          <Txt size="sm" weight="700" muted style={{ textDecorationLine: 'underline' }}>{rc('rcon.nt.reset')}</Txt>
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
        <Pressable onPress={onPlay} accessibilityRole="button" accessibilityLabel={playing ? stopLabel : playLabel} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, alignSelf: 'flex-start', paddingLeft: 4 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: BRAND.purple, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={playing ? 'stop' : 'play'} size={20} color="#fff" style={playing ? undefined : { marginLeft: 3 }} />
          </View>
          <Txt muted>{playing ? stopLabel : playLabel}</Txt>
        </Pressable>
      ) : noPreviewNote ? <Txt size="sm" faint style={{ paddingLeft: 4 }}>{noPreviewNote}</Txt> : null}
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
