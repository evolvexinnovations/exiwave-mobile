import { useEffect, useRef, useState } from 'react'
import { View, Pressable, ScrollView, ActivityIndicator, Alert, AppState, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { useVideoPlayer, type VideoPlayer } from 'expo-video'
import { prepareVideoSound } from '../media/videoSound'
import { useCallStore } from '../../core/calls/callStore'
import { useSxT } from '../../core/i18n/extra/status1130'
import { useAudioPlayer } from 'expo-audio'
import { SongPickerSheet } from '../status/SongPickerSheet'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useREditorT, type REditorKey } from '../../core/i18n/extra/r1123Editor'
import { MediaFrame, OverlayEditor, OverlayView, FilteredImage, type EditorMedia } from './EditCanvas'
import { CropView } from './CropView'
import { TextTool, NEW_TEXT, type TextDraft } from './TextTool'
import { StickerPanel, type PanelTab, type PickedSticker } from './StickerPanel'
import { VideoTimeline } from './VideoTimeline'
import { editorEngine, videoFrame } from './editorExport'
import { ExiMedia } from '../../../modules/exi-media'
import {
  FILTERS, DRAW_COLORS, BRUSH_SIZES, rotateEdit, recropEdit, rotateCropCW, overlayId, scaleOverlay, defaultTrim, formatMs, formatBytes,
  estimateBytes, selectionBytes, chatVideoPlan, statusVideoPlan, effectiveTrim, docEdited,
  type EditorDoc, type EditState, type CropRect, type FilterId, type Overlay, type Trim,
  PHOTO_SONG_MS, nextSongStart, flipCropH, FULL_CROP } from './editModel'

type Tool = 'none' | 'crop' | 'draw' | 'filter'
const FILTER_LABEL: Record<FilterId, REditorKey> = {
  original: 'red.f.original', vivid: 'red.f.vivid', warm: 'red.f.warm', cool: 'red.f.cool', mono: 'red.f.mono',
  sepia: 'red.f.sepia', fade: 'red.f.fade', drama: 'red.f.drama', noir: 'red.f.noir', pop: 'red.f.pop'
}

// expo-video / expo-audio players are configured by assignment: kept outside the components.
function setTime(p: { currentTime: number }, s: number) { try { p.currentTime = s } catch { /* not ready */ } }
function setVol(p: { volume: number; muted: boolean }, v: number, muted: boolean) { try { p.volume = v; p.muted = muted } catch { /* released */ } }
function setLoop(p: { loop: boolean }, on: boolean) { p.loop = on }

/**
 * WhatsApp-style editor for one photo or video (chat send preview rows 82–101, status rows 102–111). Tools row:
 * Crop · Rotate · Text · Draw · Emoji · GIF/Sticker · Filter (· Music for status videos). Videos also get playback
 * (play/pause, seek, volume), a thumbnail timeline with trim handles, and their length and size. Everything is kept
 * in `doc` (controlled); the parent renders the file with renderPhoto / renderVideo when sending.
 */
/** 11 Dec: the photo/video send screen's look (owner reference) - deep night background, violet outlines. */
export const EDITOR_BG = '#0B0716'
export const EDITOR_LINE = 'rgba(167,139,250,0.7)'
export const EDITOR_CHIP = 'rgba(255,255,255,0.03)'

export function MediaEditor({ media, doc, onDoc, purpose, hd, onHd, maxVideoMs, allowMusic, onClose, topExtra, footer, belowCanvas, hideHd }: {
  media: EditorMedia; doc: EditorDoc; onDoc: (d: EditorDoc) => void
  purpose: 'chat' | 'status'; hd: boolean; onHd: (v: boolean) => void
  maxVideoMs: number | null; allowMusic?: boolean
  onClose: () => void; topExtra?: React.ReactNode; footer?: React.ReactNode; belowCanvas?: React.ReactNode
  /** 11 Dec: the chat send screen shows HD in its caption bar instead of the top row. */
  hideHd?: boolean
}) {
  const t = useTheme()
  const tr = useREditorT()
  const sx = useSxT()
  const insets = useSafeAreaInsets()
  const { width: winW } = useWindowDimensions()
  const engine = editorEngine()
  const isVideo = media.kind === 'video'
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [tool, setTool] = useState<Tool>('none')
  const [selected, setSelected] = useState<string | null>(null)
  const [drawColor, setDrawColor] = useState<string>(DRAW_COLORS[2])
  const [brush, setBrush] = useState<number>(BRUSH_SIZES[1])
  const [textEdit, setTextEdit] = useState<{ id: string | null; draft: TextDraft } | null>(null)
  const [panel, setPanel] = useState<PanelTab | null>(null)
  const [cropDraft, setCropDraft] = useState<{ edit: EditState; box: CropRect } | null>(null)
  const [cropStill, setCropStill] = useState<string | null>(null)
  const latestDoc = useRef(doc)
  latestDoc.current = doc
  const setEdit = (e: EditState) => onDoc({ ...latestDoc.current, edit: e })
  const setOverlays = (list: Overlay[]) => onDoc({ ...latestDoc.current, edit: { ...latestDoc.current.edit, overlays: list } })

  // ---- video playback
  const player = useVideoPlayer(isVideo ? media.uri : null, (p) => { setLoop(p, false) })
  const duration = media.durationMs ?? 0
  const trim: Trim = isVideo ? effectiveTrim(doc, duration, maxVideoMs) : { startMs: 0, endMs: 0 }
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0)
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(1)
  const [thumbs, setThumbs] = useState<string[]>([])
  const [still, setStill] = useState<string | null>(null)
  const trimRef = useRef(trim)
  trimRef.current = trim
  const music = useAudioPlayer(doc.music?.uri ?? null)

  useEffect(() => {
    if (!isVideo || !engine) return
    let alive = true
    ExiMedia.videoThumbnails(media.uri, 10, 64).then((u) => { if (alive) setThumbs(u) }).catch(() => {})
    return () => { alive = false }
  }, [isVideo, engine, media.uri])

  // Start of the selection on open (status: a long video opens with its first 30 s selected — row 7).
  useEffect(() => {
    if (!isVideo || !duration) return
    if (!latestDoc.current.trim) onDoc({ ...latestDoc.current, trim: defaultTrim(duration, maxVideoMs) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVideo, duration])

  // Playhead + keep playback inside the selection.
  useEffect(() => {
    if (!isVideo || !player) return
    const id = setInterval(() => {
      let ms = 0
      try { ms = player.currentTime * 1000 } catch { return }
      const tt = trimRef.current
      if (player.playing && ms >= tt.endMs - 30) {
        setTime(player, tt.startMs / 1000)
        if (latestDoc.current.music) { try { music.seekTo(latestDoc.current.music.startMs / 1000) } catch { /* not loaded */ } }
        ms = tt.startMs
      }
      setPos(ms)
      setPlaying(!!player.playing)
    }, 120)
    return () => clearInterval(id)
  }, [isVideo, player, music])

  useEffect(() => { if (player) setVol(player, volume, muted || (!!doc.music && doc.removeAudio)) }, [player, volume, muted, doc.music, doc.removeAudio])
  // Leaving the app: the preview (and its sound) stops — nothing keeps playing in the background.
  useEffect(() => {
    if (!player) return
    const sub = AppState.addEventListener('change', (st) => { if (st !== 'active') { try { player.pause(); music.pause() } catch { /* released */ } } })
    return () => sub.remove()
  }, [player, music])
  // A video without any sound track: say so instead of a volume control that does nothing.
  const [noSound, setNoSound] = useState(false)
  useEffect(() => {
    if (!player) return
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') { try { setNoSound(player.availableAudioTracks.length === 0) } catch { setNoSound(false) } }
    })
    return () => sub.remove()
  }, [player])

  const togglePlay = () => {
    if (!player) return
    if (player.playing) { player.pause(); try { music.pause() } catch { /* none */ } }
    else {
      const ms = player.currentTime * 1000
      if (ms < trim.startMs || ms >= trim.endMs - 50) setTime(player, trim.startMs / 1000)
      setStill(null)
      // Sound on in the preview (TC-151 B): media audio mode + focus first (not during a call).
      void prepareVideoSound(player, useCallStore.getState().phase).finally(() => { try { player.play() } catch { /* released */ } })
      if (doc.music) { try { music.seekTo((doc.music.startMs + Math.max(0, player.currentTime * 1000 - trim.startMs)) / 1000); music.play() } catch { /* none */ } }
    }
  }
  const seek = (ms: number) => { if (player) { setTime(player, ms / 1000); setPos(ms) } }

  // Photo + song: listen from the chosen point (the posted clip is PHOTO_SONG_MS long from there).
  const [photoSongPlaying, setPhotoSongPlaying] = useState(false)
  const photoSongAt = useRef(0)
  /** The picked song's length in ms once the preview player has loaded it (null before). */
  const songMs = (): number | null => { try { const d = music.duration; return d && Number.isFinite(d) ? d * 1000 : null } catch { return null } }
  const togglePhotoSong = () => {
    const m = latestDoc.current.music
    if (!m) return
    try {
      if (photoSongPlaying) { music.pause(); setPhotoSongPlaying(false) }
      else { music.seekTo(m.startMs / 1000); music.play(); photoSongAt.current = Date.now(); setPhotoSongPlaying(true) }
    } catch { setPhotoSongPlaying(false) }
  }
  const movePhotoSong = (d: number) => {
    const m = latestDoc.current.music
    if (!m) return
    const startMs = nextSongStart(m.startMs, d, songMs())
    onDoc({ ...latestDoc.current, music: { ...m, startMs } })
    if (photoSongPlaying) { try { music.seekTo(startMs / 1000) } catch { /* none */ } }
  }
  // The preview stops after the part that will be posted, and when the photo editor closes.
  useEffect(() => {
    if (isVideo || !photoSongPlaying) return
    const id = setInterval(() => {
      const m = latestDoc.current.music
      // Also when the song itself ends first (short clips): the button goes back to Play.
      try { if (!m || (!music.playing && Date.now() - photoSongAt.current > 900) || music.currentTime * 1000 >= m.startMs + PHOTO_SONG_MS) { music.pause(); setPhotoSongPlaying(false) } } catch { setPhotoSongPlaying(false) }
    }, 250)
    return () => clearInterval(id)
  }, [isVideo, photoSongPlaying, music])
  useEffect(() => () => { try { music.pause() } catch { /* released */ } }, [music])

  // Exact filter on a paused video: show the filtered current frame.
  useEffect(() => {
    if (!isVideo || playing || doc.edit.filter === 'original' || !engine) { setStill(null); return }
    let alive = true
    const timer = setTimeout(() => { void videoFrame(media.uri, pos).then((u) => { if (alive) setStill(u) }) }, 250)
    return () => { alive = false; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVideo, playing, doc.edit.filter, Math.round(pos / 500)])

  // ---- tools
  const startCrop = () => {
    setSelected(null)
    if (player?.playing) player.pause()
    setCropDraft({ edit: doc.edit, box: doc.edit.crop })
    setTool('crop')
    if (isVideo) { setCropStill(null); void videoFrame(media.uri, pos).then(setCropStill) }
  }
  const addSticker = (s: PickedSticker) => {
    setPanel(null)
    const base = { id: overlayId('s'), x: 0.5, y: 0.45 }
    const o: Overlay = s.kind === 'image' ? { type: 'image', ...base, uri: s.uri, remote: s.thumb, w: 0.4, aspect: s.aspect || 1 }
      : { type: 'emoji', ...base, text: s.text, size: s.kind === 'shape' ? 0.16 : 0.14, ...(s.kind === 'shape' ? { color: s.color } : {}) }
    setOverlays([...doc.edit.overlays, o])
    setSelected(o.id)
    setTool('none')
  }
  const openText = (id: string | null) => {
    const o = id ? doc.edit.overlays.find((x) => x.id === id) : null
    setTextEdit({ id, draft: o && o.type === 'text' ? { text: o.text, color: o.color, size: o.size, bg: o.bg, bgColor: o.bgColor } : NEW_TEXT })
  }
  const saveText = (d: TextDraft) => {
    const cur = textEdit
    setTextEdit(null)
    if (!cur) return
    const text = d.text.trim()
    const list = latestDoc.current.edit.overlays
    if (cur.id) {
      setOverlays(text ? list.map((o) => (o.id === cur.id && o.type === 'text' ? { ...o, ...d, text } : o)) : list.filter((o) => o.id !== cur.id))
    } else if (text) {
      const o: Overlay = { type: 'text', id: overlayId('t'), ...d, text, x: 0.5, y: 0.4 }
      setOverlays([...list, o])
      setSelected(o.id)
    }
  }
  const undo = () => { setSelected(null); setOverlays(doc.edit.overlays.slice(0, -1)) }
  const removeSelected = () => { if (selected) setOverlays(doc.edit.overlays.filter((o) => o.id !== selected)); setSelected(null) }
  const resizeSelected = (f: number) => { if (selected) setOverlays(doc.edit.overlays.map((o) => (o.id === selected ? scaleOverlay(o, f) : o))) }

  // 23 Dec (owner): Music opens the in-app song library (play preview, search, categories), not the phone's folders.
  const [songsOpen, setSongsOpen] = useState(false)
  const pickMusic = async () => { setSongsOpen(true) }
  const onSong = (song: { uri: string; name: string }) => {
    setSongsOpen(false)
    onDoc({ ...latestDoc.current, music: { uri: song.uri, name: song.name, startMs: 0 } })
  }

  const needsEngine = (fn: () => void) => () => {
    if (engine) fn()
    else Alert.alert(tr('red.editFailed'), tr('red.unavailable'))
  }
  // 11 Dec (owner reference): five tools, in this order - crop (rotate lives inside crop), stickers (emoji,
  // GIFs and stickers are tabs of the one panel), adjust (filters), draw, text. Music only for status.
  const TOOLS: { key: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; on?: boolean; press: () => void; hidden?: boolean }[] = [
    { key: 'crop', icon: 'crop', label: tr('red.crop'), press: isVideo ? needsEngine(startCrop) : startCrop },
    { key: 'sticker', icon: 'sticker-emoji', label: tr('red.sticker'), press: needsEngine(() => setPanel('emoji')) },
    { key: 'filter', icon: 'tune-variant', label: tr('red.filter'), on: tool === 'filter', press: needsEngine(() => { setSelected(null); setTool(tool === 'filter' ? 'none' : 'filter') }) },
    { key: 'draw', icon: 'gesture', label: tr('red.draw'), on: tool === 'draw', press: needsEngine(() => { setSelected(null); setTool(tool === 'draw' ? 'none' : 'draw') }) },
    { key: 'text', icon: 'format-text', label: tr('red.text'), press: needsEngine(() => openText(null)) },
    // 3 Dec: photos too (status), when this build can turn a photo + song into a video.
    { key: 'music', icon: 'music-note-outline', label: tr('red.music'), hidden: !(allowMusic && (isVideo || ExiMedia.canExportStill())), press: needsEngine(() => { void pickMusic() }) }
  ]

  const sel = selected ? doc.edit.overlays.find((o) => o.id === selected) : null
  const len = trim.endMs - trim.startMs
  const plan = isVideo ? (purpose === 'status' ? statusVideoPlan(hd) : chatVideoPlan({ width: media.width, height: media.height, durationMs: duration, size: media.size ?? 0 }, docEdited(doc, duration), hd)) : null
  const outBytes = isVideo ? (plan ? estimateBytes(len, plan.videoBitrate) : selectionBytes({ width: media.width, height: media.height, durationMs: duration, size: media.size ?? 0 }, trim)) : 0
  const pill = (on: boolean) => ({ flexDirection: 'row' as const, alignItems: 'center' as const, gap: 5, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: on ? '#fff' : 'rgba(255,255,255,0.16)' })

  // 11 Dec (owner reference image): close on the left; the tools as large outlined circles on the right,
  // sized to fit the screen so none is ever cut off or hidden in a scroll. Undo appears only after an edit.
  /**
   * 17 Dec (tester TC38/TC39/TC41, "Option 1"): a photo status gets the simple editor — the photo uses the whole
   * screen, Close (and HD / Undo) on top, and five round tools floating on the right: Music, Crop, Stickers,
   * Text, Draw (no Adjust). Caption, mention, audience and Send stay at the bottom.
   */
  const simple = purpose === 'status' && !isVideo
  const SIMPLE_ORDER = ['music', 'crop', 'sticker', 'text', 'draw']
  const shown = simple
    ? SIMPLE_ORDER.map((k) => TOOLS.find((x) => x.key === k)).filter((x): x is (typeof TOOLS)[number] => !!x && !x.hidden)
    : TOOLS.filter((x) => !x.hidden)
  const extras = (doc.edit.overlays.length > 0 ? 1 : 0) + (hideHd ? 0 : 1)
  const GAP = 10
  const room = winW - 16 * 2 - 44 - GAP
  const size = simple ? 48 : Math.max(36, Math.min(52, Math.floor((room - GAP * (shown.length + extras - 1)) / (shown.length + extras))))
  const circle = (on: boolean) => ({
    width: size, height: size, borderRadius: size / 2, alignItems: 'center' as const, justifyContent: 'center' as const,
    borderWidth: 1.5, borderColor: on ? '#fff' : EDITOR_LINE, backgroundColor: on ? 'rgba(167,139,250,0.28)' : EDITOR_CHIP
  })
  return (
    <View style={{ flex: 1, backgroundColor: EDITOR_BG }}>
      <View style={[{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: GAP },
        // Option 1: the bar floats over the photo, so the photo gets the whole screen (TC39).
        simple && tool !== 'crop' && { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 5, elevation: 5 }]}>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr('red.cancel')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={32} color="#fff" /></Pressable>
        <View style={{ flex: 1 }} />
        {tool !== 'crop' && <>
          {doc.edit.overlays.length > 0 && (
            <Pressable onPress={undo} accessibilityRole="button" accessibilityLabel={tr('red.undo')} style={circle(false)}><Ionicons name="arrow-undo" size={size * 0.42} color="#fff" /></Pressable>
          )}
          {!simple && shown.map((x) => (
            <Pressable key={x.key} onPress={x.press} accessibilityRole="button" accessibilityLabel={x.label} accessibilityState={{ selected: !!x.on }}
              style={({ pressed }) => [circle(!!x.on), pressed && { opacity: 0.7 }]}>
              <MaterialCommunityIcons name={x.icon} size={Math.round(size * 0.5)} color="#fff" />
            </Pressable>
          ))}
          {!hideHd && (
            <Pressable onPress={() => onHd(!hd)} accessibilityRole="switch" accessibilityState={{ checked: hd }} accessibilityLabel={hd ? tr('red.hdOn') : tr('red.hdOff')} style={[circle(hd), hd && { backgroundColor: '#fff' }]}>
              <Txt weight="800" size="sm" color={hd ? '#000' : '#fff'}>{hd ? tr('red.hd') : tr('red.sd')}</Txt>
            </Pressable>
          )}
          {topExtra}
        </>}
      </View>

      {/* canvas */}
      <View style={tool === 'crop' || simple ? { flex: 1 } : { flex: 1, marginHorizontal: 28, marginTop: 18, marginBottom: 14 }} onLayout={(e) => { const l = e.nativeEvent.layout; if (Math.abs(l.width - box.w) > 1 || Math.abs(l.height - box.h) > 1) setBox({ w: l.width, h: l.height }) }}>
        {box.w > 0 && box.h > 0 && (tool === 'crop' && cropDraft ? (
          <CropView media={media} stillUri={cropStill} rotation={cropDraft.edit.rotation} flipH={!!cropDraft.edit.flipH} crop={cropDraft.box} filter={cropDraft.edit.filter} boxW={box.w} boxH={Math.max(80, box.h - 104)}
            onChange={(c) => setCropDraft((d) => (d ? { ...d, box: c } : d))}
            onRotate={() => setCropDraft((d) => (d ? { edit: rotateEdit(d.edit, media.width, media.height), box: rotateCropCW(d.box) } : d))}
            // 28 Dec (tester row 14): Flip (photos — the video exporter can't mirror) and a Reset that undoes turn + flip too.
            onFlip={isVideo ? undefined : () => setCropDraft((d) => (d ? { edit: { ...d.edit, flipH: !d.edit.flipH }, box: flipCropH(d.box) } : d))}
            onReset={() => setCropDraft((d) => (d ? { edit: { ...d.edit, rotation: 0, flipH: false }, box: FULL_CROP } : d))}
            onCancel={() => { setCropDraft(null); setTool('none') }}
            onDone={() => { if (cropDraft) setEdit(recropEdit(cropDraft.edit, cropDraft.box)); setCropDraft(null); setTool('none') }} />
        ) : (
          <Pressable style={{ flex: 1 }} onPress={isVideo && tool === 'none' && !selected ? togglePlay : () => setSelected(null)} accessible={false}>
            <MediaFrame media={media} edit={doc.edit} boxW={box.w} boxH={box.h} player={isVideo ? (player as VideoPlayer) : null} still={still} rounded={!simple}>
              {(f) => (engine ? (
                <OverlayEditor overlays={doc.edit.overlays} w={f.w} h={f.h} drawing={tool === 'draw'} color={drawColor} brush={brush}
                  selectedId={selected} onSelect={setSelected} onChange={setOverlays} onTapText={(id) => openText(id)} />
              ) : <OverlayView overlays={doc.edit.overlays} w={f.w} h={f.h} />)}
            </MediaFrame>
            {isVideo && !playing && tool === 'none' && !selected && (
              <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="play" size={34} color="#fff" /></View>
              </View>
            )}
          </Pressable>
        ))}
        {!box.w && <ActivityIndicator color="#fff" style={{ marginTop: 40 }} />}
      </View>

      {/* tool options */}
      {tool === 'draw' && (
        <View style={{ paddingHorizontal: 10, paddingVertical: 6, gap: 6 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, alignItems: 'center', paddingHorizontal: 4 }}>
            {DRAW_COLORS.map((c) => (
              <Pressable key={c} onPress={() => setDrawColor(c)} accessibilityRole="radio" accessibilityState={{ checked: c === drawColor }} hitSlop={4}
                style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c, borderWidth: c === drawColor ? 3 : 1.5, borderColor: c === drawColor ? t.colors.primary : 'rgba(255,255,255,0.7)' }} />
            ))}
            <View style={{ width: 1, height: 22, backgroundColor: 'rgba(255,255,255,0.3)' }} />
            {BRUSH_SIZES.map((b, i) => (
              <Pressable key={b} onPress={() => setBrush(b)} accessibilityRole="radio" accessibilityState={{ checked: b === brush }} accessibilityLabel={`${tr('red.brush')} ${i + 1}`}
                style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: b === brush ? 'rgba(255,255,255,0.25)' : 'transparent' }}>
                <View style={{ width: 6 + i * 6, height: 6 + i * 6, borderRadius: 10, backgroundColor: drawColor }} />
              </Pressable>
            ))}
            <Pressable onPress={() => setTool('none')} accessibilityRole="button" style={{ paddingHorizontal: 14, height: 32, borderRadius: 16, justifyContent: 'center', backgroundColor: t.colors.primary }}>
              <Txt size="sm" weight="800" color="#fff">{tr('red.done')}</Txt>
            </Pressable>
          </ScrollView>
          <Txt size="xs" color="rgba(255,255,255,0.65)" style={{ textAlign: 'center' }}>{tr('red.drawHint')}</Txt>
        </View>
      )}
      {tool === 'filter' && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 10, paddingVertical: 6 }}>
          {FILTERS.map((f) => {
            const on = doc.edit.filter === f.id
            const thumb = isVideo ? thumbs[Math.floor(thumbs.length / 2)] : media.uri
            return (
              <Pressable key={f.id} onPress={() => setEdit({ ...doc.edit, filter: f.id })} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={tr(FILTER_LABEL[f.id])}
                style={{ alignItems: 'center', gap: 3 }}>
                <View style={{ width: 58, height: 58, borderRadius: 10, overflow: 'hidden', borderWidth: on ? 2.5 : 0, borderColor: '#fff', backgroundColor: '#222' }}>
                  {thumb ? <FilteredImage uri={thumb} filter={f.id} width={58} height={58} /> : null}
                </View>
                <Txt size="xs" weight={on ? '800' : '600'} color="#fff">{tr(FILTER_LABEL[f.id])}</Txt>
              </Pressable>
            )
          })}
        </ScrollView>
      )}
      {sel && tool === 'none' && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, paddingVertical: 6 }}>
          {sel.type === 'text' && <SmallBtn icon="create-outline" label={tr('red.edit')} onPress={() => openText(sel.id)} />}
          {sel.type !== 'path' && <SmallBtn icon="remove" label={tr('red.smaller')} onPress={() => resizeSelected(1 / 1.2)} />}
          {sel.type !== 'path' && <SmallBtn icon="add" label={tr('red.bigger')} onPress={() => resizeSelected(1.2)} />}
          <SmallBtn icon="trash-outline" label={tr('red.delete')} onPress={removeSelected} danger />
        </View>
      )}
      {!engine && !isVideo && tool === 'none' && <Txt size="xs" color="rgba(255,255,255,0.6)" style={{ textAlign: 'center', paddingVertical: 4 }}>{tr('red.unavailable')}</Txt>}

      {/* video: playback, timeline, length + size */}
      {isVideo && tool !== 'crop' && (
        <View style={{ paddingHorizontal: 10, gap: 4, paddingTop: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable onPress={togglePlay} accessibilityRole="button" accessibilityLabel={playing ? tr('red.v.pause') : tr('red.v.play')} hitSlop={8} style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={playing ? 'pause' : 'play'} size={24} color="#fff" />
            </Pressable>
            <Txt size="sm" weight="700" color="#fff" style={{ fontVariant: ['tabular-nums'] }}>{formatMs(Math.max(0, pos - trim.startMs))} / {formatMs(len)}</Txt>
            <View style={{ flex: 1 }} />
            {noSound ? <Txt size="xs" color="rgba(255,255,255,0.75)">{sx('sx.video.noSound')}</Txt> : <>
            <Pressable onPress={() => setMuted((m) => !m)} accessibilityRole="button" accessibilityLabel={muted ? tr('red.v.unmute') : tr('red.v.mute')} hitSlop={8} style={{ padding: 4 }}>
              <Ionicons name={muted ? 'volume-mute' : volume < 0.5 ? 'volume-low' : 'volume-high'} size={22} color="#fff" />
            </Pressable>
            <View accessibilityRole="adjustable" accessibilityLabel={tr('red.v.volume')} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 22 }}>
              {[0.2, 0.4, 0.6, 0.8, 1].map((v, i) => (
                <Pressable key={v} onPress={() => { setVolume(v); setMuted(false) }} hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }}
                  style={{ width: 6, height: 8 + i * 3.5, borderRadius: 2, backgroundColor: !muted && volume >= v - 0.01 ? '#fff' : 'rgba(255,255,255,0.3)' }} />
              ))}
            </View>
            </>}
          </View>
          {duration > 0 && (
            <VideoTimeline thumbs={thumbs} durationMs={duration} trim={trim} maxMs={maxVideoMs} playheadMs={pos}
              onTrim={(next, moved) => { if (player?.playing) player.pause(); onDoc({ ...latestDoc.current, trim: next }); seek(moved === 'end' ? next.endMs : next.startMs) }}
              onSeek={(ms) => seek(Math.min(Math.max(ms, trim.startMs), trim.endMs))} />
          )}
          <Txt size="xs" weight="600" color="rgba(255,255,255,0.8)" style={{ textAlign: 'center' }}>
            {tr('red.v.selected').replace('{len}', formatMs(len)).replace('{total}', formatMs(duration))}{outBytes > 0 ? `  ·  ${tr('red.v.size').replace('{size}', formatBytes(outBytes))}` : ''}{media.size ? `  (${formatBytes(media.size)})` : ''}
          </Txt>
          {maxVideoMs != null && duration > maxVideoMs + 500 && <Txt size="xs" color="#FDE68A" style={{ textAlign: 'center' }}>{tr('red.v.max30')}</Txt>}
          {doc.music && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.14)', maxWidth: 200 }}>
                <Ionicons name="musical-notes" size={14} color="#fff" />
                <Txt size="xs" weight="700" color="#fff" numberOfLines={1} style={{ flexShrink: 1 }}>{doc.music.name ?? tr('red.music')}</Txt>
                <Pressable onPress={() => onDoc({ ...latestDoc.current, music: null, removeAudio: false })} accessibilityRole="button" accessibilityLabel={tr('red.v.removeMusic')} hitSlop={8}><Ionicons name="close-circle" size={16} color="#fff" /></Pressable>
              </View>
              <Pressable onPress={() => { const m = latestDoc.current.music; if (m) onDoc({ ...latestDoc.current, music: { ...m, startMs: nextSongStart(m.startMs, -5000, songMs()) } }) }} accessibilityRole="button" style={pill(false)}><Txt size="xs" weight="700" color="#fff">−5s</Txt></Pressable>
              <Txt size="xs" color="#fff">{tr('red.v.musicFrom').replace('{t}', formatMs(doc.music.startMs))}</Txt>
              <Pressable onPress={() => { const m = latestDoc.current.music; if (m) onDoc({ ...latestDoc.current, music: { ...m, startMs: nextSongStart(m.startMs, 5000, songMs()) } }) }} accessibilityRole="button" style={pill(false)}><Txt size="xs" weight="700" color="#fff">+5s</Txt></Pressable>
              <Pressable onPress={() => onDoc({ ...latestDoc.current, removeAudio: !latestDoc.current.removeAudio })} accessibilityRole="switch" accessibilityState={{ checked: !doc.removeAudio }} style={pill(!doc.removeAudio)}>
                <Ionicons name={doc.removeAudio ? 'volume-mute' : 'volume-high'} size={14} color={doc.removeAudio ? '#fff' : '#000'} />
                <Txt size="xs" weight="700" color={doc.removeAudio ? '#fff' : '#000'}>{tr('red.v.originalSound')}</Txt>
              </Pressable>
            </View>
          )}
        </View>
      )}
      {/* 3 Dec: a song on a photo status (posted as a short video with the song — see ComposeStatus). */}
      {!isVideo && doc.music && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'center', paddingHorizontal: 12, paddingTop: 6 }}>
          <Pressable onPress={togglePhotoSong} accessibilityRole="button" accessibilityLabel={tr(photoSongPlaying ? 'red.v.pause' : 'red.v.play')} style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' }}>
            <Ionicons name={photoSongPlaying ? 'pause' : 'play'} size={16} color="#fff" />
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.14)', maxWidth: 170, flexShrink: 1 }}>
            <Ionicons name="musical-notes" size={14} color="#fff" />
            <Txt size="xs" weight="700" color="#fff" numberOfLines={1} style={{ flexShrink: 1 }}>{doc.music.name ?? tr('red.music')}</Txt>
            <Pressable onPress={() => { try { music.pause() } catch { /* none */ } setPhotoSongPlaying(false); onDoc({ ...latestDoc.current, music: null }) }} accessibilityRole="button" accessibilityLabel={tr('red.v.removeMusic')} hitSlop={8}><Ionicons name="close-circle" size={16} color="#fff" /></Pressable>
          </View>
          <Pressable onPress={() => movePhotoSong(-5000)} accessibilityRole="button" style={pill(false)}><Txt size="xs" weight="700" color="#fff">−5s</Txt></Pressable>
          {/* 3 Dec (phone): the long "Music starts at 0:00" pushed +5s onto its own line; the time alone fits. */}
          <View accessible accessibilityLabel={tr('red.v.musicFrom').replace('{t}', formatMs(doc.music.startMs))}><Txt size="xs" weight="700" color="#fff">{formatMs(doc.music.startMs)}</Txt></View>
          <Pressable onPress={() => movePhotoSong(5000)} accessibilityRole="button" style={pill(false)}><Txt size="xs" weight="700" color="#fff">+5s</Txt></Pressable>
        </View>
      )}
      {/* Option 1: the tools float on the right, over the photo. */}
      {simple && tool !== 'crop' && (
        <View pointerEvents="box-none" style={{ position: 'absolute', right: 12, top: insets.top + 70, gap: 12 }}>
          {shown.map((x) => (
            <Pressable key={x.key} onPress={x.press} accessibilityRole="button" accessibilityLabel={x.label} accessibilityState={{ selected: !!x.on }}
              style={({ pressed }) => [circle(!!x.on), { backgroundColor: x.on ? 'rgba(167,139,250,0.55)' : 'rgba(0,0,0,0.45)', borderColor: 'rgba(255,255,255,0.35)' }, pressed && { opacity: 0.7 }]}>
              <MaterialCommunityIcons name={x.icon} size={24} color="#fff" />
            </Pressable>
          ))}
        </View>
      )}
      {belowCanvas}
      {footer}

      <TextTool visible={!!textEdit} initial={textEdit?.draft ?? NEW_TEXT} onDone={saveText} onCancel={() => setTextEdit(null)} />
      <StickerPanel visible={!!panel} initialTab={panel ?? 'emoji'} onPick={addSticker} onClose={() => setPanel(null)} />
      <SongPickerSheet visible={songsOpen} onClose={() => setSongsOpen(false)} onPick={onSong} />
    </View>
  )
}

function SmallBtn({ icon, label, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: danger ? 'rgba(239,68,68,0.85)' : 'rgba(255,255,255,0.16)' }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={16} color="#fff" />
      <Txt size="xs" weight="700" color="#fff">{label}</Txt>
    </Pressable>
  )
}
