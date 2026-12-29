import { VoiceStatusRecorder } from './VoiceStatusRecorder'
import { VoiceStatusPreview } from './VoiceStatusPreview'
import { useLocale } from '../../core/i18n'
import { ScheduleSheet, formatWhen } from '../chat/ScheduledUi'
import { setStatusPublishAt, scheduleOk } from './statusSchedule'
import { useParT } from '../../core/i18n/extra/parity'
import { useEffect, useRef, useState } from 'react'
import { View, Pressable, Modal, TextInput, Alert, KeyboardAvoidingView, Platform, ActivityIndicator, Keyboard, ToastAndroid } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as MediaLibrary from 'expo-media-library/legacy'
import * as ImagePicker from 'expo-image-picker'
import { File } from 'expo-file-system'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useW8T } from '../../core/i18n/extra/wave8'
import { useStatusT } from './ui'
import { useStatusPrivacy } from './statusPrivacy'
import { StatusPrivacyPanel } from '../../app/status/privacy'
import {
  postTextStatus, postMediaStatus, type MediaDraft, statusVideoMaxPlainBytes, uploadPercent, videoPayload,
  TEXT_BACKGROUNDS, TEXT_MAX_CHARS, CAPTION_MAX_CHARS, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS,
  STATUS_VIDEO_BITRATE, STATUS_VIDEO_SHORT_SIDE, charLimit, clampChars, clampWithNotice, countChars, statusTextSizeFor, videoNeedsPreparing,
  STATUS_FONTS, STATUS_ALIGNS, nextOf, statusFontStyle, type StatusFont, type StatusAlign
} from './model'
import { UploadCancelled } from '../../modules/transfers'
import { errorMessage } from '../../shared/errors'
import { useSxT } from '../../core/i18n/extra/status1130'
import { ExiCalls } from '../../../modules/exi-calls'
import { MentionPicker } from './MentionPicker'
import { sendStatusMentions } from './mentions'
import { normalizeMentions, mentionLine } from './mentionsModel'
import { useR8T } from '../../core/i18n/extra/round8more'
import { useREditorT } from '../../core/i18n/extra/r1123Editor'
import { useContacts } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { InAppCamera, type CapturedMedia } from '../camera/InAppCamera'
import { useComposerKeyboardInset } from '../chat/composerKeyboard'
import { preparePhoto } from '../chat/preparePhoto'
import { useR5T } from '../../core/i18n/extra/r1205'
import { StatusMediaPicker, type PickerTool } from './StatusMediaPicker'
import { visibleStatusTools, SONGS_ENABLED, toolState, AI_IMAGES_AVAILABLE, type StatusToolKey } from './statusAddModel'
import { StatusLayoutSheet, MusicStatusSheet, type MusicClip } from './StatusExtras'
import { imageMimeFromName, type GalleryAsset } from './r1116Model'
import { MediaEditor } from '../editor/MediaEditor'
import { ExiMedia } from '../../../modules/exi-media'
import type { EditorMedia } from '../editor/EditCanvas'
import { useMediaInfo, renderPhoto, renderVideo, editorEngine } from '../editor/editorExport'
import { EMPTY_DOC, docEdited, statusVideoPlan, photoSongSpec, type EditorDoc } from '../editor/editModel'
import { postChannelMedia, postChannelText } from '../channels/channelStatus'
import { musicWave, endsWithNewMention, statusVideoNeedsExport } from './statusComposeModel'

/** Full-screen status composer (text / photo / video / voice / music / layout). Used by the Status screen and the home Status tab. */

export type ComposeMode = 'text' | 'image' | 'video' | 'voice'
type Mode = ComposeMode

/**
 * Older builds without the editor engine: longer than 30 s → only the first 30 s; too big → re-encoded (720p).
 * Returns null when this phone can't convert it and it doesn't fit as it is.
 */
type VideoSource = { uri: string; width?: number; height?: number; duration?: number | null; fileSize?: number }
async function fitStatusVideo(a: VideoSource, maxBytes: number): Promise<{ uri: string; bytes: Uint8Array; file?: { uri: string; size: number }; durationMs?: number } | null> {
  const size = a.fileSize ?? (() => { try { return new File(a.uri).size } catch { return null } })()
  if (!videoNeedsPreparing(a.duration, size, maxBytes)) return { uri: a.uri, ...(await videoPayload(a.uri, size ?? undefined)), durationMs: a.duration ?? undefined }
  for (const bitrate of [STATUS_VIDEO_BITRATE, Math.round(STATUS_VIDEO_BITRATE / 2)]) {
    try {
      const out = await ExiCalls.prepareStatusVideo(a.uri, MAX_VIDEO_SECONDS * 1000, a.width ?? 0, a.height ?? 0, STATUS_VIDEO_SHORT_SIDE, bitrate)
      if (out.size <= maxBytes) return { uri: out.uri, ...(await videoPayload(out.uri, out.size)), durationMs: out.durationMs }
    } catch { break }
  }
  return null
}

/**
 * `channel` (23 Dec, tester rows 37–38 / owner mockup "Create Channel Status"): the same composer and editor (crop, text,
 * stickers, draw, filters) posting to a channel's Status — photo, video or text; no audience, mentions or schedule.
 */
export function ComposeStatus({ visible, onClose, onPosted, initialMode = 'text', channel }: { visible: boolean; onClose: () => void; onPosted: () => void; initialMode?: ComposeMode; channel?: { id: string; name: string } }) {
  const t = useTheme()
  const tr = useT()
  const st = useStatusT()
  const par = useParT()
  const w = useW8T()
  const sx = useSxT()
  const r5 = useR5T()
  const [scheduling, setScheduling] = useState(false)
  const locale = useLocale()
  const ed = useREditorT()
  const privacy = useStatusPrivacy()
  const audienceLabel = privacy.mode === 'CONTACTS_EXCEPT' && privacy.except.length
    ? `${w('w8.privacy.except').replace('…', '')} (${privacy.except.length})`
    : privacy.mode === 'SELECTED' ? `${w('w8.privacy.only').replace('…', '')} (${privacy.only.length})` : w('w8.privacy.contacts')
  const [mode, setMode] = useState<Mode>(initialMode)
  // Opened again from another button (text vs photo/video): start in that mode.
  const [shownFor, setShownFor] = useState<string>('')
  const openKey = visible ? initialMode : ''
  if (openKey !== shownFor) { setShownFor(openKey); if (visible) setMode(initialMode) }
  const [preparing, setPreparing] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [bg, setBg] = useState<string>(TEXT_BACKGROUNDS[0])
  // 17 Dec (tester TC43): text status font + alignment.
  const [font, setFont] = useState<StatusFont>('bold')
  const [align, setAlign] = useState<StatusAlign>('center')
  const [caption, setCaption] = useState('')
  /** Voice / music statuses: the recorded or clipped audio. */
  const [media, setMedia] = useState<(MediaDraft & { uri: string }) | null>(null)
  /** Photo / video statuses: the picked item, edited in the editor until Send. */
  const [pick, setPick] = useState<EditorMedia | null>(null)
  const [doc, setDoc] = useState<EditorDoc>(EMPTY_DOC)
  const [hd, setHd] = useState(false)
  const info = useMediaInfo(pick)
  const [busy, setBusy] = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)
  const r8 = useR8T()
  const { nameOf } = useContacts()
  const myId = useAuthStore((s) => s.userId)
  const [mentions, setMentions] = useState<string[]>([])
  const [mentionOpen, setMentionOpen] = useState(false)
  const [layoutOpen, setLayoutOpen] = useState(false)
  const [musicOpen, setMusicOpen] = useState(false)
  /** TC7: the person listened and tapped "Use this recording". */
  const [voiceUsed, setVoiceUsed] = useState(false)

  function clearPick() { setPick(null); setDoc(EMPTY_DOC); setHd(false); preparedRef.current = null }
  function reset() { setText(''); setCaption(''); setMedia(null); clearPick(); setBusy(false); setMentions([]); setPreparing(null) }
  function close() { reset(); onClose() }
  function switchMode(m: Mode) { if (m !== mode) { setMedia(null); clearPick(); setCaption('') } setMode(m) }

  const [cameraOpen, setCameraOpen] = useState(false)
  const insets = useSafeAreaInsets()
  const root = useRef<View>(null)
  // TC-348: this composer is a Modal — its own window, the one the keyboard types into.
  const kb = useComposerKeyboardInset(root, { ownWindow: true })
  const [kbOpen, setKbOpen] = useState(false)
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', () => setKbOpen(true))
    const b = Keyboard.addListener('keyboardDidHide', () => setKbOpen(false))
    return () => { a.remove(); b.remove() }
  }, [])

  /** Something picked or recorded → into the editor (videos of any length / size: trimmed + compressed on Send — row 7). */
  function openEditor(m: EditorMedia) {
    const target: Mode = m.kind === 'video' ? 'video' : 'image'
    if (target !== mode) { setCaption(''); setMode(target) }
    setDoc(EMPTY_DOC)
    setPick(m)
  }

  function onCaptured(c: CapturedMedia) {
    setCameraOpen(false)
    openEditor({ kind: c.kind === 'video' ? 'video' : 'image', uri: c.uri, width: c.width ?? 0, height: c.height ?? 0, durationMs: c.durationMs, mimeType: c.mimeType })
  }

  async function browse() {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
      if (!perm.granted) { Alert.alert(tr('common.permissionNeeded'), tr('chat.permPhoto')); return }
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: mode === 'video' ? ['videos'] : ['images', 'videos'], quality: 1 })
      if (r.canceled || !r.assets?.[0]) return
      const a = r.assets[0]
      openEditor({ kind: a.type === 'video' ? 'video' : 'image', uri: a.uri, width: a.width, height: a.height, durationMs: a.duration ?? undefined, size: a.fileSize, mimeType: a.mimeType, fileName: a.fileName })
    } catch { Alert.alert(tr('chat.couldNotOpen'), st('statusx.couldNotPick')) }
  }

  /** A photo or video from the gallery grid. */
  /** The file of a gallery item, or null when it's gone (see pickFromGrid). */
  async function galleryFileUri(g: GalleryAsset): Promise<string | null> {
    if (g.uri.startsWith('file:') || g.uri.startsWith('content:')) return pickedFileMissing(g.uri) ? null : g.uri
    try { return (await MediaLibrary.getAssetInfoAsync(g.id, { shouldDownloadFromNetwork: true }))?.localUri ?? null } catch { return null }
  }

  /**
   * 5 Dec (owner mockup): several photos / videos ticked → Next → each becomes its own status (same audience),
   * photos at status quality. Videos longer than the status limit need trimming, so those are left out (and said).
   */
  async function postMany(list: GalleryAsset[]) {
    // A channel status is one photo / video at a time: the first one picked opens in the editor.
    if (channel) { if (list[0]) void pickFromGrid(list[0]); return }
    if (postingRef.current) return
    postingRef.current = true
    setBusy(true)
    let posted = 0, failed = 0, long = 0
    try {
      for (let i = 0; i < list.length; i++) {
        const g = list[i]
        setPreparing(r5('r5.gal.posting', { i: i + 1, n: list.length }))
        try {
          const uri = await galleryFileUri(g)
          if (!uri) { failed++; continue }
          if (g.mediaType === 'video') {
            // Longer than 30 s → the first 30 s; too big → re-encoded (same as a single video). Can't → left out.
            const v = await fitStatusVideo({ uri, width: g.width, height: g.height, duration: g.duration }, await statusVideoMaxPlainBytes())
            if (!v) { long++; continue }
            await postMediaStatus('video', { bytes: v.bytes, file: v.file, mimeType: 'video/mp4', width: g.width, height: g.height, durationMs: v.durationMs })
          } else {
            const p = await preparePhoto({ uri, width: g.width, height: g.height, mimeType: imageMimeFromName(g.filename) }, hd ? 'hd' : 'standard')
            await postMediaStatus('image', { bytes: p.bytes, mimeType: p.mime, width: p.width, height: p.height })
          }
          posted++
        } catch { failed++ }
      }
    } finally {
      setPreparing(null); setBusy(false); postingRef.current = false
    }
    const notes = [posted > 0 ? r5('r5.gal.postedMany', { n: posted }) : '', long > 0 ? r5('r5.gal.longSkipped', { n: long }) : '', failed > 0 ? st('statusx.couldNotPick') : ''].filter(Boolean)
    if (notes.length) Alert.alert(notes.join('\n'))
    if (posted > 0) { reset(); onPosted() }
  }

  async function pickFromGrid(g: GalleryAsset) {
    try {
      // iOS hands out ph:// ids; the file itself is at localUri.
      let uri = g.uri
      // Deleted (or moved) since the grid loaded: say so instead of opening an empty editor (TC-299).
      // 5 Dec (owner): "says the photo is no longer on my phone, but it is". Asking Android for the asset's details
      // can fail for other reasons (location permission, limited photo access), and every failure was reported as
      // "gone". A file the grid already points to is checked directly; details are asked only when needed.
      const direct = uri.startsWith('file:') || uri.startsWith('content:')
      if (direct) {
        if (pickedFileMissing(uri)) { Alert.alert(tr('chat.couldNotOpen'), sx('sx.media.gone')); return }
      } else {
        let info: Awaited<ReturnType<typeof MediaLibrary.getAssetInfoAsync>> | null = null
        try { info = await MediaLibrary.getAssetInfoAsync(g.id, { shouldDownloadFromNetwork: true }) } catch { info = null }
        if (!info?.localUri) { Alert.alert(tr('chat.couldNotOpen'), sx('sx.media.gone')); return }
        uri = info.localUri
      }
      openEditor({ kind: g.mediaType === 'video' ? 'video' : 'image', uri, width: g.width, height: g.height, durationMs: g.duration != null ? Math.round(g.duration * 1000) : undefined, mimeType: g.mediaType === 'video' ? 'video/mp4' : imageMimeFromName(g.filename), fileName: g.filename })
    } catch { Alert.alert(tr('chat.couldNotOpen'), st('statusx.couldNotPick')) }
  }

  function onMusic(m: MusicClip) {
    setMusicOpen(false)
    setMode('voice')
    setVoiceUsed(false)
    clearPick()
    void (async () => {
      try {
        const bytes = await new File(m.uri).bytes()
        if (bytes.length > MAX_VIDEO_BYTES) { Alert.alert(tr('common.tooLarge'), ed('red.music.failed')); return }
        setMedia({ bytes, mimeType: 'audio/mp4', durationMs: m.durationMs, wave: musicWave(m.name), uri: m.uri })
        setCaption(`♪ ${m.name}`.slice(0, CAPTION_MAX_CHARS))
      } catch { Alert.alert(ed('red.music.failed')) }
    })()
  }

  /**
   * 3 Dec: a photo with a song → the edited photo shown for 15 s with the song, as an MP4 (posted as a video
   * status, so every viewer — also on older app versions — sees the photo and hears the song).
   */
  async function photoWithSong(m: EditorMedia, song: { uri: string; startMs: number }): Promise<(MediaDraft & { uri: string }) | null> {
    setPreparing(ed('red.applying'))
    // The photo with its edits (or as picked, re-saved as a JPEG so the encoder can read it).
    const r = await renderPhoto(m, { ...doc, music: null }, hd ? 'hd' : 'standard')
    const photo = r ?? await (async () => {
      const p = await preparePhoto({ uri: m.uri, width: m.width, height: m.height, mimeType: m.mimeType ?? 'image/jpeg' }, hd ? 'hd' : 'standard')
      return { uri: p.uri, width: p.width ?? m.width, height: p.height ?? m.height }
    })()
    setPreparing(ed('red.preparingVideo').replace('{p}', '0'))
    const timer = setInterval(() => { const p = ExiMedia.exportProgress(); if (p >= 0) setPreparing(ed('red.preparingVideo').replace('{p}', String(p))) }, 400)
    try {
      const v = await ExiMedia.exportStill(photoSongSpec(photo, song))
      if (v.size > (await statusVideoMaxPlainBytes())) { Alert.alert(tr('common.tooLarge'), ed('red.videoFailed')); return null }
      return { ...(await videoPayload(v.uri, v.size)), mimeType: 'video/mp4', width: v.width, height: v.height, durationMs: v.durationMs, uri: v.uri }
    } catch {
      Alert.alert(ed('red.music'), ed('red.music.failed'))
      return null
    } finally { clearInterval(timer) }
  }

  /** The picked photo/video with its edits → bytes ready to post. */
  async function finalMedia(): Promise<(MediaDraft & { uri: string }) | null> {
    const m = info ?? pick
    if (!m) return null
    if (m.kind === 'image' && doc.music) return photoWithSong(m, doc.music)
    if (m.kind === 'image') {
      setPreparing(ed('red.applying'))
      const r = await renderPhoto(m, doc, hd ? 'hd' : 'standard')
      if (r) {
        const bytes = await new File(r.uri).bytes()
        if (bytes.length > MAX_IMAGE_BYTES) { Alert.alert(tr('common.tooLarge'), st('statusx.photoTooLarge')); return null }
        return { bytes, mimeType: 'image/jpeg', width: r.width, height: r.height, uri: r.uri }
      }
      const mime = m.mimeType && ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(m.mimeType) ? m.mimeType : (m.mimeType === 'image/heic' ? 'image/heic' : 'image/jpeg')
      let bytes: Uint8Array = await new File(m.uri).bytes()
      let out = { uri: m.uri, width: m.width, height: m.height, mime }
      // HEIC (not shown everywhere), Standard quality, or too big for a status: re-saved as a JPEG.
      if (mime === 'image/heic' || bytes.length > MAX_IMAGE_BYTES || (!hd && mime !== 'image/gif')) {
        const p = await preparePhoto({ uri: m.uri, width: m.width, height: m.height, mimeType: mime }, hd ? 'hd' : 'standard')
        bytes = p.bytes; out = { uri: p.uri, width: p.width ?? m.width, height: p.height ?? m.height, mime: p.mime }
      }
      if (bytes.length > MAX_IMAGE_BYTES) { Alert.alert(tr('common.tooLarge'), st('statusx.photoTooLarge')); return null }
      return { bytes, mimeType: out.mime, width: out.width, height: out.height, uri: out.uri }
    }
    // Video. Up to 60 s; above the relay limit it goes straight to storage when the server offers it (TC-151),
    // so a normal phone video is posted as it is — not re-compressed — up to that limit.
    const duration = m.durationMs ?? 0
    const size = m.size ?? 0
    const maxBytes = await statusVideoMaxPlainBytes()
    if (editorEngine()) {
      if (!statusVideoNeedsExport({ edited: docEdited(doc, duration), durationMs: duration, size, hd, width: m.width, height: m.height, maxMs: MAX_VIDEO_SECONDS * 1000, maxBytes })) {
        return { ...(await videoPayload(m.uri, size)), mimeType: m.mimeType === 'video/3gpp' ? 'video/3gpp' : 'video/mp4', width: m.width, height: m.height, durationMs: duration || undefined, uri: m.uri }
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        setPreparing(ed('red.preparingVideo').replace('{p}', '0'))
        const r = await renderVideo(m, doc, statusVideoPlan(hd, attempt), { hd, maxMs: MAX_VIDEO_SECONDS * 1000, onProgress: (p) => setPreparing(ed('red.preparingVideo').replace('{p}', String(p))) })
        if (r.musicDropped) Alert.alert(ed('red.music'), ed('red.v.musicDropped'))
        if (r.size <= maxBytes) return { ...(await videoPayload(r.uri, r.size)), mimeType: 'video/mp4', width: r.width, height: r.height, durationMs: r.durationMs, uri: r.uri }
      }
      Alert.alert(tr('common.tooLarge'), ed('red.videoFailed'))
      return null
    }
    setPreparing(st('statusx.preparingVideo'))
    const fit = await fitStatusVideo({ uri: m.uri, width: m.width, height: m.height, duration, fileSize: size || undefined }, maxBytes)
    if (!fit) { Alert.alert(tr('common.tooLarge'), st('statusx.videoFailed')); return null }
    if (duration > MAX_VIDEO_SECONDS * 1000 + 500) Alert.alert(st('statusx.video'), st('statusx.videoCut'))
    return { bytes: fit.bytes, file: fit.file, mimeType: 'video/mp4', width: m.width, height: m.height, durationMs: fit.durationMs, uri: fit.uri }
  }

  // Upload state (TC-151): progress %, Cancel, and Retry that re-uses the prepared video (no second encode).
  const [uploading, setUploading] = useState<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const postingRef = useRef(false)
  const preparedRef = useRef<(MediaDraft & { uri: string }) | null>(null)
  function cancelUpload() { abortRef.current?.abort() }

  /** Post at a chosen time (the server hides it from everyone else until then). */
  async function postAt(at: Date) {
    if (!scheduleOk(at, Date.now())) { Alert.alert(r5('r5.ss.bad')); return }
    setStatusPublishAt(at)
    try { await post() } finally { setStatusPublishAt(null) }
    if (Platform.OS === 'android') ToastAndroid.show(r5('r5.ss.done', { when: formatWhen(at, locale) }), ToastAndroid.LONG)
  }

  async function post() {
    if (postingRef.current) return // tapping Post again while it posts never makes a second status
    postingRef.current = true
    setBusy(true)
    try {
      const who = normalizeMentions(mentions, myId)
      const cap = caption.trim().slice(0, CAPTION_MAX_CHARS) || undefined
      let own = null
      if (channel && mode === 'text') await postChannelText(channel.id, text, bg)
      else if (mode === 'text') own = await postTextStatus(text, bg, undefined, who, { font, align })
      else if (mode === 'voice') own = media ? await postMediaStatus('voice', { ...media, bg, caption: cap, mentions: who }) : null
      else {
        let draft: (MediaDraft & { uri: string }) | null = preparedRef.current
        if (!draft) {
          // 17 Dec (tester TC40): a photo that can't be made said "This video couldn't be prepared…".
          try { draft = await finalMedia() } catch { Alert.alert(ed('red.editFailed'), ed((info ?? pick)?.kind === 'image' ? 'red.photoFailed' : 'red.videoFailed')) }
          setPreparing(null)
          if (!draft) { setBusy(false); postingRef.current = false; return }
          preparedRef.current = draft
        }
        const ctl = new AbortController()
        abortRef.current = ctl
        setUploading(0)
        // A photo with a song was made into a video (photoWithSong): post it as a video.
        const kind = mode === 'video' || draft.mimeType.startsWith('video/') ? 'video' : 'image'
        const songCap = kind === 'video' && mode !== 'video' && !cap && doc.music?.name ? `♪ ${doc.music.name}`.slice(0, CAPTION_MAX_CHARS) : cap
        if (channel) await postChannelMedia(channel.id, kind, { ...draft, caption: songCap }, { signal: ctl.signal, onProgress: (f) => setUploading(uploadPercent(f)) })
        else own = await postMediaStatus(kind, { ...draft, caption: songCap, mentions: who }, undefined, {
          signal: ctl.signal, onProgress: (f) => setUploading(uploadPercent(f))
        })
      }
      // Tell the mentioned people (in the background: the status is already posted).
      if (own && who.length) void sendStatusMentions(own.id, who).catch(() => {})
      preparedRef.current = null
      setUploading(null); abortRef.current = null; postingRef.current = false
      reset(); onPosted()
    } catch (e) {
      setBusy(false); setPreparing(null); setUploading(null); abortRef.current = null; postingRef.current = false
      if (e instanceof UploadCancelled) { Alert.alert(st('statusx.video'), sx('sx.upload.cancelled')); return }
      if (e instanceof Error && e.message === 'NO_AUDIENCE') {
        Alert.alert(w('w8.privacy.title'), w('w8.privacy.noAudience'), [
          { text: tr('common.cancel'), style: 'cancel' },
          { text: w('w8.privacy.entry'), onPress: () => setPrivacyOpen(true) }
        ])
      } else {
        // Upload failed (network): offer Retry with the same prepared video.
        Alert.alert(tr('chat.notSent'), errorMessage(e, st('statusx.postFailed')), [
          { text: tr('common.cancel'), style: 'cancel', onPress: () => { preparedRef.current = null } },
          { text: sx('sx.upload.retry'), onPress: () => { void post() } }
        ])
      }
    }
  }

  const canPost = mode === 'text' ? text.trim().length > 0 : mode === 'voice' ? !!media : !!pick
  const textLimit = charLimit(text, TEXT_MAX_CHARS)
  const captionLimit = charLimit(caption, CAPTION_MAX_CHARS)
  const textSize = statusTextSizeFor(text)
  // Typing stops at the limit; pasted text beyond it is cut at a whole character AND the person is told.
  const cutToldAt = useRef(0)
  function onTextChange(v: string) {
    const r = clampWithNotice(v, TEXT_MAX_CHARS)
    setText(r.text)
    if (r.cut && countChars(v) - TEXT_MAX_CHARS > 1 && Date.now() - cutToldAt.current > 4000) {
      cutToldAt.current = Date.now()
      Alert.alert(st('statusx.text'), sx('sx.text.pasteCut').replace('{max}', String(TEXT_MAX_CHARS)))
    }
  }

  // ---- text status: the box grows inside a scroll view that ends above the keyboard; the caret line is kept in view (rows 34–36).
  const textBox = useRef({ viewport: 0, content: 0, caret: 0, width: 0 })

  const MODES: { m: Mode; icon: keyof typeof Ionicons.glyphMap; label: string }[] = ([
    { m: 'text', icon: 'text', label: st('statusx.text') },
    { m: 'image', icon: 'image', label: st('statusx.photo') },
    { m: 'video', icon: 'videocam', label: st('statusx.video') },
    { m: 'voice', icon: 'mic', label: par('par.vs.voice') }
  ] as { m: Mode; icon: keyof typeof Ionicons.glyphMap; label: string }[]).filter((x) => !channel || x.m !== 'voice') // channels: photo, video or text
  const pickerOpen = (mode === 'image' || mode === 'video') && !pick
  const editing = (mode === 'image' || mode === 'video') && !!pick

  // TC-299: the Add Status tools, in this order. Music and Layout need the on-device editor; AI Images needs image
  // generation in Exi AI, which isn't offered yet — it says so instead of pretending to generate anything.
  const TOOL_LOOK: Record<StatusToolKey, { icon: keyof typeof Ionicons.glyphMap; colors: readonly [string, string]; label: string; open: () => void }> = {
    text: { icon: 'text', colors: ['#8B5CF6', '#6D4AFF'], label: sx('sx.tool.text'), open: () => switchMode('text') },
    music: { icon: 'musical-notes', colors: ['#EC4899', '#F43F5E'], label: sx('sx.tool.music'), open: () => setMusicOpen(true) },
    layout: { icon: 'grid', colors: ['#06B6D4', '#3B82F6'], label: sx('sx.tool.layout'), open: () => setLayoutOpen(true) },
    voice: { icon: 'mic', colors: ['#22C55E', '#14B8A6'], label: sx('sx.tool.voice'), open: () => switchMode('voice') },
    ai: { icon: 'sparkles', colors: ['#F59E0B', '#F97316'], label: sx('sx.tool.ai'), open: () => {} }
  }
  // Channel status: no extra tools (text / music / layout / voice / AI are for personal statuses).
  const statusTools: PickerTool[] = (channel ? [] : visibleStatusTools()).map((key) => {
    const look = TOOL_LOOK[key]
    const state = toolState(key, { editor: editorEngine(), aiImages: AI_IMAGES_AVAILABLE })
    const onPress = state === 'ready' ? look.open
      : state === 'needsUpdate' ? () => Alert.alert(look.label, sx('sx.tool.needsUpdate'))
      : () => Alert.alert(sx('sx.ai.title'), sx('sx.ai.body'), [{ text: sx('sx.ok') }])
    return { key, icon: look.icon, colors: look.colors, label: look.label, onPress, dimmed: state !== 'ready' }
  })

  const onCaption = (v: string) => {
    const next = clampChars(v, CAPTION_MAX_CHARS)
    // Typing "@" starts a mention (row 110).
    if (endsWithNewMention(caption, next)) setMentionOpen(true)
    setCaption(next)
  }

  const channelSend = channel ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 18, paddingHorizontal: 12 }}>
        <Ionicons name="radio-outline" size={15} color="#fff" />
        <Txt size="xs" weight="700" color="#fff" numberOfLines={1} style={{ flexShrink: 1 }}>{channel.name}</Txt>
      </View>
      <Pressable onPress={post} disabled={!canPost || busy} accessibilityRole="button" accessibilityLabel={par('par.send')}
        style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: canPost ? t.colors.primary : 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' }}>
        {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="send" size={22} color="#fff" />}
      </Pressable>
    </View>
  ) : null
  const mentionAudienceSend = channelSend ?? (
    <View style={{ gap: 8 }}>
      {mentions.length > 0 && (
        <Pressable onPress={() => setMentionOpen(true)} accessibilityRole="button" style={{ alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 }}>
          <Txt size="sm" weight="700" color="#fff" numberOfLines={1}>{mentionLine(mentions.map((id) => nameOf(id)))}</Txt>
        </Pressable>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable onPress={() => setMentionOpen(true)} accessibilityRole="button" accessibilityLabel={r8('r8.sm.mention')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, backgroundColor: mentions.length ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.35)', borderRadius: 18, paddingHorizontal: 12 }}>
          <Ionicons name="at" size={15} color={mentions.length ? '#0F172A' : '#fff'} />
          <Txt size="xs" weight="700" color={mentions.length ? '#0F172A' : '#fff'}>{mentions.length ? `${r8('r8.sm.mention')} · ${mentions.length}` : r8('r8.sm.mention')}</Txt>
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Pressable onPress={() => setPrivacyOpen(true)} accessibilityRole="button" accessibilityLabel={w('w8.privacy.entry')}
            style={{ alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 18, paddingHorizontal: 12 }}>
            <Ionicons name={privacy.mode === 'CONTACTS' ? 'people' : 'lock-closed'} size={15} color="#fff" />
            <Txt size="xs" weight="700" color="#fff" numberOfLines={1} style={{ flexShrink: 1 }}>{audienceLabel}</Txt>
            <Ionicons name="chevron-forward" size={13} color="#fff" />
          </Pressable>
        </View>
        {/* 6 Dec (owner list): schedule this status — same picker as scheduled messages, up to 7 days ahead. */}
        <Pressable onPress={() => setScheduling(true)} disabled={!canPost || busy} accessibilityRole="button" accessibilityLabel={r5('r5.ss.schedule')}
          style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center', opacity: canPost ? 1 : 0.5, marginRight: 8 }}>
          <Ionicons name="time-outline" size={22} color="#fff" />
        </Pressable>
        {scheduling && <ScheduleSheet title={r5('r5.ss.schedule')} hint={r5('r5.ss.hint')} onClose={() => setScheduling(false)} onPick={(at) => { setScheduling(false); void postAt(at) }} />}
        <Pressable onPress={post} disabled={!canPost || busy} accessibilityRole="button" accessibilityLabel={par('par.send')}
          style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: canPost ? t.colors.primary : 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' }}>
          {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="send" size={22} color="#fff" />}
        </Pressable>
      </View>
    </View>
  )

  const captionBox = (
    <View style={{ backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 22, paddingHorizontal: 14, paddingVertical: 4 }}>
      <TextInput value={caption} onChangeText={onCaption} placeholder={st('statusx.caption')} placeholderTextColor="rgba(255,255,255,0.6)" style={{ color: '#fff', fontSize: 16, minHeight: 40, maxHeight: 100 }} multiline />
      {captionLimit.showCounter && <LimitNote limit={captionLimit} max={CAPTION_MAX_CHARS} />}
    </View>
  )

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={() => { if (editing) clearPick(); else close() }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: mode === 'text' || mode === 'voice' ? bg : '#000' }}>
        {/* Android: paddingBottom = the part of the screen the keyboard covers (0 when the window resizes itself). */}
        <View ref={root} onLayout={kb.onLayout} style={{ flex: 1, paddingBottom: kb.inset }}>
          {editing && info ? (
            // Photo / video editor: crop, rotate, text, draw, emoji, GIF/stickers, filters, HD; videos: trim (30 s), playback, music.
            <MediaEditor key={info.uri} media={info} doc={doc} onDoc={setDoc} purpose="status" hd={hd} onHd={setHd}
              maxVideoMs={info.kind === 'video' ? MAX_VIDEO_SECONDS * 1000 : null} allowMusic={SONGS_ENABLED} onClose={clearPick}
              footer={<View style={{ paddingHorizontal: 12, paddingBottom: (kb.inset > 0 ? 0 : insets.bottom) + 10, paddingTop: 8, gap: 8 }}>{captionBox}{mentionAudienceSend}</View>} />
          ) : editing ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>
          ) : (
            <>
              {/* top bar: Close + one segmented control, under the status bar; while typing, a colour button replaces the swatches */}
              {mode === 'text' && !pickerOpen ? (
                /* 17 Dec (tester TC42/TC43): full-screen text status — back on the left, Done (closes the keyboard) on the right. */
                <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 10, paddingBottom: 4, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Pressable onPress={close} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('common.back')}
                    style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
                    <Ionicons name="arrow-back" size={26} color="#fff" />
                  </Pressable>
                  <View style={{ flex: 1 }} />
                  {/* The other kinds stay one tap away (the old mode switch): photo/video and voice. */}
                  {MODES.filter((x) => x.m !== 'text' && x.m !== 'video').map(({ m, icon, label }) => (
                    <Pressable key={m} onPress={() => switchMode(m)} hitSlop={6} accessibilityRole="button" accessibilityLabel={label}
                      style={({ pressed }) => [{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.22)' }, pressed && { opacity: 0.7 }]}>
                      <Ionicons name={icon} size={19} color="#fff" />
                    </Pressable>
                  ))}
                  <Pressable onPress={() => Keyboard.dismiss()} accessibilityRole="button" style={({ pressed }) => [{ paddingHorizontal: 16, height: 38, borderRadius: 19, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.22)' }, pressed && { opacity: 0.7 }]}>
                    <Txt weight="800" color="#fff">{ed('red.done')}</Txt>
                  </Pressable>
                </View>
              ) : (
              <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 10, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable onPress={close} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('common.cancel')}
                  style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)' }, pressed && { opacity: 0.7 }]}>
                  <Ionicons name="close" size={24} color="#fff" />
                </Pressable>
                {pickerOpen ? (
                  // TC-299: the Add Status screen — its tools are right below, so no mode switch here.
                  <Txt size="lg" weight="800" color="#fff" accessibilityRole="header" style={{ flex: 1 }}>{sx('sx.add.title')}</Txt>
                ) : (
                <View accessibilityRole="tablist" style={{ flex: 1, flexDirection: 'row', padding: 3, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.25)' }}>
                  {MODES.map(({ m, icon, label }) => {
                    const on = mode === m
                    return (
                      <Pressable key={m} onPress={() => switchMode(m)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label}
                        style={({ pressed }) => [{ flex: 1, height: 44, borderRadius: 21, alignItems: 'center', justifyContent: 'center', gap: 1, backgroundColor: on ? '#fff' : 'transparent' }, pressed && !on && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
                        <Ionicons name={icon} size={17} color={on ? '#0F172A' : '#fff'} />
                        <Txt weight="700" color={on ? '#0F172A' : '#fff'} numberOfLines={1} style={{ fontSize: 11, lineHeight: 14 }}>{label}</Txt>
                      </Pressable>
                    )
                  })}
                </View>
                )}
                {pickerOpen && (
                  <Pressable onPress={() => { void browse() }} hitSlop={8} accessibilityRole="button" accessibilityLabel={st('statusx.gallery')}
                    style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' }, pressed && { opacity: 0.7 }]}>
                    <Ionicons name="images-outline" size={22} color="#fff" />
                  </Pressable>
                )}
              </View>
              )}

              {mode === 'text' ? (
                // 5 Dec (owner, TC-593–595: "text goes behind the keyboard after a few lines"): a card that ends above the
                // keyboard (the parent's paddingBottom is the keyboard), the "n / 700" counter on top, and a text box that
                // scrolls itself — Android keeps the line being typed in view; the whole text can be scrolled while typing.
                // 17 Dec (TC42/TC43): the text fills the screen (no card); Aa / colour / alignment float on the right.
                <View style={{ flex: 1, marginBottom: 6, paddingRight: 58 }}
                  onLayout={(e) => { textBox.current.viewport = e.nativeEvent.layout.height; textBox.current.width = e.nativeEvent.layout.width }}>
                  <View style={{ position: 'absolute', right: 10, top: 6, gap: 12, zIndex: 2 }}>
                    <Pressable onPress={() => setFont((f) => nextOf(STATUS_FONTS, f))} accessibilityRole="button" accessibilityLabel={sx('sx.text.font')}
                      style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
                      <Txt color="#fff" style={{ fontSize: 17, ...statusFontStyle(font) }}>Aa</Txt>
                    </Pressable>
                    <Pressable onPress={() => setBg((c) => nextOf(TEXT_BACKGROUNDS, c as typeof TEXT_BACKGROUNDS[number]))} accessibilityRole="button" accessibilityLabel={sx('sx.text.colour')}
                      style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
                      <Ionicons name="color-palette" size={22} color="#fff" />
                    </Pressable>
                    <Pressable onPress={() => setAlign((a) => nextOf(STATUS_ALIGNS, a))} accessibilityRole="button" accessibilityLabel={sx('sx.text.align')}
                      style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
                      <MaterialCommunityIcons name={align === 'left' ? 'format-align-left' : align === 'right' ? 'format-align-right' : 'format-align-center'} size={22} color="#fff" />
                    </Pressable>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-start', paddingHorizontal: 18, paddingTop: 4 }}>
                    <TextCounter limit={textLimit} max={TEXT_MAX_CHARS} />
                  </View>
                  <TextInput
                    value={text} onChangeText={onTextChange} placeholder={st('statusx.typeHere')} placeholderTextColor="rgba(255,255,255,0.6)"
                    multiline autoFocus scrollEnabled textAlignVertical="center" /* 28 Dec (tester row 18): stays centred while typing (it jumped to the top) */
                    onSelectionChange={(e) => { textBox.current.caret = e.nativeEvent.selection.end }}
                    style={{ flex: 1, color: '#fff', ...textSize, ...statusFontStyle(font), textAlign: align, paddingHorizontal: 18, paddingVertical: 10, includeFontPadding: false }}
                  />
                </View>
              ) : mode === 'voice' ? (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
                  {media ? (
                    /* 15 Dec (tester TC7): listen first — play/pause, seek, speed — then Record again / Use this recording. */
                    media.uri ? (
                      <VoiceStatusPreview uri={media.uri} durationMs={media.durationMs ?? 0} wave={media.wave ?? []} accent={bg}
                        used={voiceUsed} onUse={() => setVoiceUsed(true)} onAgain={() => { setMedia(null); setCaption(''); setVoiceUsed(false) }} />
                    ) : (
                      <Pressable onPress={() => { setMedia(null); setCaption('') }} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.3)' }}><Txt color="#fff" weight="700">{par('par.vs.again')}</Txt></Pressable>
                    )
                  ) : (
                    <View style={{ alignItems: 'center', gap: 18 }}>
                      <VoiceStatusRecorder onRecorded={(d) => { setVoiceUsed(false); setMedia({ bytes: d.bytes, mimeType: 'audio/mp4', durationMs: d.durationMs, wave: d.wave, uri: d.uri }) }} />
                      {editorEngine() && SONGS_ENABLED && (
                        <Pressable onPress={() => setMusicOpen(true)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.3)' }}>
                          <Ionicons name="musical-notes" size={18} color="#fff" />
                          <Txt color="#fff" weight="700">{ed('red.music.pick')}</Txt>
                        </Pressable>
                      )}
                    </View>
                  )}
                </View>
              ) : (
                // Camera icon → the full media picker (tools on top, recent photos/videos grid with a Camera tile — rows 18, 70).
                <View style={{ flex: 1 }}>
                  <StatusMediaPicker
                    mode={mode === 'video' ? 'video' : 'image'}
                    onPick={(g) => { void pickFromGrid(g) }}
                    onPickMany={(list) => { void postMany(list) }}
                    onCamera={() => setCameraOpen(true)}
                    onBrowse={() => { void browse() }}
                    tools={statusTools}
                  />
                  <Txt size="xs" color="rgba(255,255,255,0.6)" style={{ textAlign: 'center', paddingTop: 4 }}>{st('statusx.limits')}</Txt>
                </View>
              )}

              {/* bottom bar: swatches (hidden while typing — the colour button is on top then) / caption, then mention · audience · send */}
              {!pickerOpen && (
                <View style={{ paddingHorizontal: 12, paddingBottom: (kb.inset > 0 ? 0 : insets.bottom) + 10, paddingTop: 8, gap: 10 }}>
                  {(mode === 'text' && !kbOpen) || mode === 'voice' ? (
                    <Row gap={10} style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
                      {TEXT_BACKGROUNDS.map((c) => (
                        <Pressable key={c} onPress={() => setBg(c)} accessibilityRole="radio" accessibilityState={{ checked: bg === c }} hitSlop={4}
                          style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c, borderWidth: bg === c ? 3 : 1.5, borderColor: bg === c ? '#fff' : 'rgba(255,255,255,0.6)' }} />
                      ))}
                    </Row>
                  ) : null}
                  {mode === 'voice' && media ? captionBox : null}
                  {mentionAudienceSend}
                </View>
              )}
              {pickerOpen && <View style={{ height: insets.bottom }} />}
            </>
          )}
        </View>
      </KeyboardAvoidingView>
      {(preparing || uploading !== null) && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <ActivityIndicator color="#fff" size="large" />
          <Txt color="#fff" weight="700">{uploading !== null ? sx('sx.upload.progress').replace('{p}', String(uploading)) : preparing}</Txt>
          {uploading !== null && (
            <View style={{ width: 220, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' }}>
              <View style={{ width: `${uploading}%`, height: 6, backgroundColor: '#fff' }} />
            </View>
          )}
          {uploading !== null && (
            <Pressable onPress={cancelUpload} accessibilityRole="button" style={{ paddingHorizontal: 18, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)' }}>
              <Txt color="#fff" weight="700">{tr('common.cancel')}</Txt>
            </Pressable>
          )}
        </View>
      )}
      <InAppCamera visible={cameraOpen} initialKind={mode === 'video' ? 'video' : 'image'} maxVideoSeconds={MAX_VIDEO_SECONDS}
        onCaptured={onCaptured} onClose={() => setCameraOpen(false)} />
      <MentionPicker visible={mentionOpen} initial={mentions} onClose={() => setMentionOpen(false)} onDone={(ids) => { setMentions(ids); setMentionOpen(false); setCaption((c) => c.replace(/@$/, '')) }} />
      <StatusLayoutSheet visible={layoutOpen} onClose={() => setLayoutOpen(false)} onDone={(r) => { setLayoutOpen(false); /* 28 Dec (row 17): after the sheet has gone (two windows changing at once showed black) */ setTimeout(() => openEditor({ kind: 'image', uri: r.uri, width: r.width, height: r.height, mimeType: 'image/jpeg' }), 350) }} />
      <MusicStatusSheet visible={musicOpen} onClose={() => setMusicOpen(false)} onDone={onMusic} />
      <Modal visible={privacyOpen} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setPrivacyOpen(false)}>
        <StatusPrivacyPanel onBack={() => setPrivacyOpen(false)} />
      </Modal>
    </Modal>
  )
}

/** "N characters left" near the limit; at the limit, a clear message. */
function LimitNote({ limit, max }: { limit: { left: number; reached: boolean }; max: number }) {
  const st = useStatusT()
  return (
    <Txt size="xs" weight="700" color={limit.reached ? '#FDE68A' : 'rgba(255,255,255,0.85)'} style={{ textAlign: 'center', marginTop: 6 }}>
      {limit.reached ? st('statusx.limitReached').replace('{max}', String(max)) : st('statusx.charsLeft').replace('{n}', String(limit.left))}
    </Txt>
  )
}

/** TC-159: the text status counter — "n / max" always, amber near the limit, red with a message at it. */
function TextCounter({ limit, max }: { limit: { count: number; left: number; state: 'normal' | 'near' | 'reached' }; max: number }) {
  const sx = useSxT()
  const color = limit.state === 'reached' ? '#FCA5A5' : limit.state === 'near' ? '#FDE68A' : 'rgba(255,255,255,0.8)'
  return (
    <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', marginTop: 8, gap: 2 }}>
      <Txt size="xs" weight="700" color={color} style={{ fontVariant: ['tabular-nums'] }}>
        {sx('sx.text.counter').replace('{n}', String(limit.count)).replace('{max}', String(max))}
      </Txt>
      {limit.state === 'near' && <Txt size="xs" color={color}>{sx('sx.text.near').replace('{left}', String(limit.left))}</Txt>}
      {limit.state === 'reached' && <Txt size="xs" weight="700" color={color}>{sx('sx.text.reached')}</Txt>}
    </View>
  )
}

/** A file:// the grid gave us that's really gone (content:// can't be checked here; the editor reports those). */
function pickedFileMissing(uri: string): boolean {
  if (!uri.startsWith('file:')) return false
  try { return !new File(uri).exists } catch { return false }
}
