import { useEffect, useState } from 'react'
import { View, Image, Modal, Pressable, ActivityIndicator, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import * as DocumentPicker from 'expo-document-picker'
import { useAudioPlayer } from 'expo-audio'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useREditorT } from '../../core/i18n/extra/r1123Editor'
import { ExiMedia } from '../../../modules/exi-media'
import { SongLibrary } from './SongLibrary'
import { downloadTrack } from './SongPickerSheet'
import type { MusicTrack } from '../../modules/music'
import { useStatusVoice1215T } from '../../core/i18n/extra/statusVoice1215'
import { COLLAGES, collageCells, collageSpec, musicClip, formatMs, type CollageId } from '../editor/editModel'

function playFrom(p: { seekTo: (s: number) => Promise<void> | void; play: () => void }, s: number) {
  try { void p.seekTo(s); p.play() } catch { /* not loaded yet */ }
}

/**
 * Status "Layout" (row 18): pick a layout (2 stacked, 2 side by side, 3 or 4), choose the photos, and they become one
 * picture that then opens in the photo editor like any other status photo.
 */
export function StatusLayoutSheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: (r: { uri: string; width: number; height: number }) => void }) {
  const t = useTheme()
  const tr = useREditorT()
  const insets = useSafeAreaInsets()
  const [busy, setBusy] = useState(false)
  // 28 Dec (tester row 17: "the preview displays a black screen"): after picking, the photos are shown in their
  // sections first (drawn here, from the photos themselves); "Use" makes the one picture. A render that couldn't read
  // any photo now fails out loud instead of handing back a black picture.
  const [chosen, setChosen] = useState<{ id: CollageId; uris: string[] } | null>(null)
  async function choose(id: CollageId, count: number) {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: count, orderedSelection: true, quality: 1 })
      if (r.canceled || !r.assets?.length) return
      setChosen({ id, uris: r.assets.slice(0, count).map((a) => a.uri) })
    } catch {
      Alert.alert(tr('red.editFailed'))
    }
  }
  async function use() {
    if (!chosen || busy) return
    try {
      setBusy(true)
      const out = await ExiMedia.renderCollage(collageSpec(chosen.id, chosen.uris))
      setBusy(false)
      setChosen(null)
      onDone({ uri: out.uri, width: out.width, height: out.height })
    } catch {
      setBusy(false)
      Alert.alert(tr('red.editFailed'))
    }
  }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('red.cancel')} />
      <View style={{ backgroundColor: '#14161F', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, paddingBottom: insets.bottom + 16, gap: 14 }}>
        <Txt weight="800" size="lg" color="#fff">{tr('red.layout.title')}</Txt>
        {chosen ? (
          <View collapsable={false} style={{ alignItems: 'center', gap: 12 }}>
            <View style={{ width: '62%', aspectRatio: 9 / 16, borderRadius: 10, overflow: 'hidden', backgroundColor: '#000', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' }}>
              {collageCells(chosen.id, 0.01).slice(0, chosen.uris.length).map((cell, i) => (
                <Image key={i} source={{ uri: chosen.uris[i] }} resizeMode="cover" accessibilityIgnoresInvertColors
                  style={{ position: 'absolute', left: `${cell.x * 100}%`, top: `${cell.y * 100}%`, width: `${cell.w * 100}%`, height: `${cell.h * 100}%` }} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 12, alignSelf: 'stretch' }}>
              <Pressable onPress={() => setChosen(null)} disabled={busy} accessibilityRole="button" style={{ flex: 1, height: 46, borderRadius: 23, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center' }}>
                <Txt weight="700" color="#fff">{tr('red.cancel')}</Txt>
              </Pressable>
              <Pressable onPress={() => { void use() }} disabled={busy} accessibilityRole="button" style={{ flex: 1, height: 46, borderRadius: 23, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
                <Txt weight="800" color="#fff">{tr('red.done')}</Txt>
              </Pressable>
            </View>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, display: chosen ? 'none' : 'flex' }}>
          {COLLAGES.map((c) => (
            <Pressable key={c.id} onPress={() => { void choose(c.id, c.count) }} accessibilityRole="button" accessibilityLabel={tr('red.layout.pick').replace('{n}', String(c.count))}
              style={({ pressed }) => [{ flex: 1, alignItems: 'center', gap: 6 }, pressed && { opacity: 0.7 }]}>
              <View style={{ width: '100%', aspectRatio: 9 / 16, maxWidth: 72, borderRadius: 6, overflow: 'hidden', backgroundColor: '#000', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' }}>
                {collageCells(c.id, 0.04).map((cell, i) => (
                  <View key={i} style={{ position: 'absolute', left: `${cell.x * 100}%`, top: `${cell.y * 100}%`, width: `${cell.w * 100}%`, height: `${cell.h * 100}%`, backgroundColor: t.colors.primary, opacity: 0.55 + i * 0.1 }} />
                ))}
              </View>
              <Txt size="xs" weight="700" color="#fff">{tr('red.layout.pick').replace('{n}', String(c.count))}</Txt>
            </Pressable>
          ))}
        </View>
        {busy && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'center' }}><ActivityIndicator color="#fff" /><Txt color="#fff">{tr('red.layout.making')}</Txt></View>}
      </View>
    </Modal>
  )
}

export type MusicClip = { uri: string; durationMs: number; name: string; bytes: number }

/**
 * Status "Music" (row 18): choose a song, choose which 30 s to share (listen first), and it is posted as an audio
 * status (played like a voice status, with the song name as its caption).
 */
export function MusicStatusSheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: (m: MusicClip) => void }) {
  const t = useTheme()
  const tr = useREditorT()
  const sv = useStatusVoice1215T()
  const insets = useSafeAreaInsets()
  const [song, setSong] = useState<{ uri: string; name: string; durationMs: number } | null>(null)
  const [start, setStart] = useState(0)
  const [busy, setBusy] = useState(false)
  const player = useAudioPlayer(song?.uri ?? null)

  async function pickSong() {
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true })
      if (r.canceled || !r.assets?.[0]) return
      const a = r.assets[0]
      let durationMs = 0
      try { durationMs = (await ExiMedia.probeVideo(a.uri)).durationMs } catch { /* unknown */ }
      setStart(0)
      setSong({ uri: a.uri, name: (a.name ?? '').replace(/\.[a-z0-9]+$/i, '') || tr('red.music'), durationMs })
    } catch { /* closed */ }
  }
  // 15 Dec (tester TC8): opening shows the in-app song library (no jump to the phone's audio folders).
  const [fetching, setFetching] = useState<string | null>(null)
  async function pickFromLibrary(tr2: MusicTrack) {
    if (fetching) return
    setFetching(tr2.id)
    try {
      const uri = await downloadTrack(tr2)
      setStart(0)
      setSong({ uri, name: `${tr2.title} · ${tr2.artist}`, durationMs: tr2.durationMs })
    } catch {
      Alert.alert(tr('red.music.failed'))
    } finally { setFetching(null) }
  }
  useEffect(() => { if (!visible) { try { player.pause() } catch { /* none */ } } }, [visible, player])

  const clip = musicClip(song?.durationMs ?? 30_000, start)
  const step = (d: number) => { const c = musicClip(song?.durationMs ?? 30_000, start + d); setStart(c.startMs); playFrom(player, c.startMs / 1000) }

  async function use() {
    if (!song) return
    setBusy(true)
    try { player.pause() } catch { /* none */ }
    try {
      const r = await ExiMedia.exportAudio({ uri: song.uri, startMs: clip.startMs, endMs: song.durationMs ? clip.endMs : clip.startMs + 30_000 })
      setBusy(false)
      onDone({ uri: r.uri, durationMs: r.durationMs, name: song.name, bytes: r.size })
      setSong(null)
    } catch {
      setBusy(false)
      Alert.alert(tr('red.music.failed'))
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('red.cancel')} />
      <View style={{ backgroundColor: '#14161F', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, paddingBottom: insets.bottom + 16, gap: 14, ...(song ? null : { height: '82%' }) }}>
        <Txt weight="800" size="lg" color="#fff">{song ? tr('red.music.title') : sv('sl15.title')}</Txt>
        {!song ? (
          <SongLibrary onPick={(x) => { void pickFromLibrary(x) }} onFromPhone={() => { void pickSong() }} busyId={fetching} />
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="musical-notes" size={22} color="#fff" /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt weight="800" color="#fff" numberOfLines={1}>{song.name}</Txt>
                <Txt size="xs" color="rgba(255,255,255,0.7)">{formatMs(clip.startMs)} – {formatMs(clip.endMs)}{song.durationMs ? ` / ${formatMs(song.durationMs)}` : ''}</Txt>
              </View>
              <Pressable onPress={() => { try { player.pause() } catch { /* none */ } setSong(null) }} accessibilityRole="button" hitSlop={8}><Txt size="sm" weight="700" color="rgba(255,255,255,0.85)">{tr('red.music.change')}</Txt></Pressable>
            </View>
            <Txt size="xs" color="rgba(255,255,255,0.75)">{tr('red.music.part')}</Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
              <Pressable onPress={() => step(-10_000)} accessibilityRole="button" style={{ paddingHorizontal: 14, height: 38, borderRadius: 19, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' }}><Txt weight="700" color="#fff">−10s</Txt></Pressable>
              <Pressable onPress={() => playFrom(player, clip.startMs / 1000)} accessibilityRole="button" accessibilityLabel={tr('red.v.play')} style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' }}>
                <Ionicons name="play" size={26} color="#fff" />
              </Pressable>
              <Pressable onPress={() => step(10_000)} accessibilityRole="button" style={{ paddingHorizontal: 14, height: 38, borderRadius: 19, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' }}><Txt weight="700" color="#fff">+10s</Txt></Pressable>
            </View>
            <Pressable onPress={() => { void use() }} disabled={busy} accessibilityRole="button"
              style={{ height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.primary, flexDirection: 'row', gap: 8 }}>
              {busy ? <><ActivityIndicator color="#fff" /><Txt weight="800" color="#fff">{tr('red.music.preparing')}</Txt></> : <Txt weight="800" color="#fff">{tr('red.done')}</Txt>}
            </Pressable>
          </>
        )}
      </View>
    </Modal>
  )
}
