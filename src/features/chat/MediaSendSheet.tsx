import { useEffect, useRef, useState } from 'react'
import { Modal, View, Image, Pressable, TextInput, ScrollView, KeyboardAvoidingView, Platform, Alert, ActivityIndicator } from 'react-native'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Txt, AccentButton } from '../../ui/components'
import { useParT } from '../../core/i18n/extra/parity'
import { useREditorT } from '../../core/i18n/extra/r1123Editor'
import { useMediaPrefs, type PhotoQuality } from './mediaPrefs'
import { MediaEditor, EDITOR_BG, EDITOR_LINE } from '../editor/MediaEditor'
import { withSystemDialog } from '../security/systemDialogs'
import { MAX_MEDIA_PER_SEND } from './attachLimit'
import { useR5T } from '../../core/i18n/extra/r1205'
import type { EditorMedia } from '../editor/EditCanvas'
import { useMediaInfo, renderPhoto, renderVideo, editorEngine } from '../editor/editorExport'
import { ExiMedia } from '../../../modules/exi-media'
import { EMPTY_DOC, docEdited, chatVideoPlan, type EditorDoc } from '../editor/editModel'

export type PickedMedia = { uri: string; type: 'image' | 'video'; mimeType?: string | null; fileName?: string | null; width?: number; height?: number; duration?: number | null }

const toEditorMedia = (p: PickedMedia): EditorMedia => ({ kind: p.type, uri: p.uri, width: p.width ?? 0, height: p.height ?? 0, durationMs: p.duration ?? undefined, mimeType: p.mimeType, fileName: p.fileName })

/**
 * WhatsApp's send preview: several photos/videos at once (an album), each editable (crop, rotate, text, drawing,
 * emoji / GIF / stickers, filters; videos also trim with a thumbnail timeline, play/pause/seek/volume, length and
 * size), a caption, Standard/HD quality and View once. Nothing is sent until the send button: then every edited
 * item is rendered to a new file (tester rows 82–101), the album is updated, and the chat sends it as before.
 */
export function MediaSendSheet({ items, onChange, onClose, onSend }: { items: PickedMedia[]; onChange: (items: PickedMedia[]) => void; onClose: () => void; onSend: (opts: { caption: string; quality: PhotoQuality; viewOnce: boolean }) => void }) {
  const par = useParT()
  const tr = useREditorT()
  const insets = useSafeAreaInsets()
  const r5 = useR5T()
  const defaultQuality = useMediaPrefs((s) => s.photoQuality)
  const [sel, setSel] = useState(0)
  const [caption, setCaption] = useState('')
  const [quality, setQuality] = useState<PhotoQuality>(defaultQuality)
  const [viewOnce, setViewOnce] = useState(false)
  const [docs, setDocs] = useState<Record<string, EditorDoc>>({})
  const [busy, setBusy] = useState<{ label: string; p: number } | null>(null)
  const visible = items.length > 0
  const cur = items[Math.min(sel, items.length - 1)]
  const canViewOnce = items.length === 1
  const info = useMediaInfo(cur ? toEditorMedia(cur) : null)
  const reset = () => { setSel(0); setCaption(''); setViewOnce(false); setQuality(defaultQuality); setDocs({}); setBusy(null) }
  const close = () => { reset(); onClose() }

  /** 11 Dec: the photo button in the caption bar adds more to this send (up to the 10-per-send limit). */
  async function addMore() {
    const room = MAX_MEDIA_PER_SEND - items.length
    if (room <= 0) { Alert.alert(r5('r5.lim.title'), r5('r5.lim.body', { max: MAX_MEDIA_PER_SEND, n: 1 })); return }
    try {
      const r = await withSystemDialog(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 1, videoMaxDuration: 180, allowsMultipleSelection: true, selectionLimit: room, orderedSelection: true }))
      if (r.canceled || !r.assets?.length) return
      const kept = r.assets.slice(0, room)
      if (r.assets.length > room) Alert.alert(r5('r5.lim.title'), r5('r5.lim.body', { max: MAX_MEDIA_PER_SEND, n: r.assets.length - room }))
      const next = [...items, ...kept.map((a): PickedMedia => ({ uri: a.uri, type: a.type === 'video' ? 'video' : 'image', mimeType: a.mimeType, fileName: a.fileName, width: a.width, height: a.height, duration: a.duration }))]
      onChange(next)
      setSel(items.length)
      if (next.length > 1) setViewOnce(false)
    } catch { /* picker closed */ }
  }

  // The chat's send handler reads the album from its own state: after onChange(edited) we wait for that
  // render (items === the edited list) and then call the newest onSend.
  const onSendRef = useRef(onSend)
  onSendRef.current = onSend
  const pending = useRef<{ items: PickedMedia[]; opts: { caption: string; quality: PhotoQuality; viewOnce: boolean } } | null>(null)
  useEffect(() => {
    const p = pending.current
    if (p && items === p.items) { pending.current = null; reset(); onSendRef.current(p.opts) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])

  /** Renders every edited (or, for Standard videos, too big) item; null = cancelled. */
  async function prepare(withEdits: boolean): Promise<PickedMedia[] | null> {
    const out: PickedMedia[] = []
    const hd = quality === 'hd'
    for (const [i, it] of items.entries()) {
      const doc = withEdits ? docs[it.uri] : undefined
      let m = toEditorMedia(it)
      if (it.type === 'video' && editorEngine()) {
        try { const v = await ExiMedia.probeVideo(it.uri); m = { ...m, width: v.width || m.width, height: v.height || m.height, durationMs: v.durationMs || m.durationMs, size: v.size } } catch { /* picker numbers */ }
      } else if (it.type === 'image' && doc && editorEngine()) {
        try { const p = await ExiMedia.probeImage(it.uri); m = { ...m, width: p.width || m.width, height: p.height || m.height } } catch { /* picker numbers */ }
      }
      const label = items.length > 1 ? `${i + 1}/${items.length}` : ''
      if (it.type === 'image') {
        if (!doc || !docEdited(doc)) { out.push(it); continue }
        setBusy({ label: `${tr('red.applying')} ${label}`, p: -1 })
        const r = await renderPhoto(m, doc, quality)
        out.push(r ? { ...it, uri: r.uri, width: r.width, height: r.height, mimeType: r.mime, fileName: null } : it)
        continue
      }
      const edited = docEdited(doc, m.durationMs ?? 0)
      const plan = editorEngine() ? chatVideoPlan({ width: m.width, height: m.height, durationMs: m.durationMs ?? 0, size: m.size ?? 0 }, edited, hd) : null
      if (!plan) { out.push(it); continue }
      setBusy({ label: `${tr('red.preparingVideo').replace(' {p}%', '')} ${label}`, p: 0 })
      const r = await renderVideo(m, doc ?? EMPTY_DOC, plan, { hd, maxMs: null, onProgress: (p) => setBusy((b) => (b ? { ...b, p } : b)) })
      out.push({ ...it, uri: r.uri, width: r.width, height: r.height, duration: r.durationMs, mimeType: 'video/mp4', fileName: null })
    }
    return out
  }

  async function send() {
    if (busy) return
    const opts = { caption: caption.trim(), quality, viewOnce: viewOnce && canViewOnce }
    let next: PickedMedia[] | null = null
    try {
      next = await prepare(true)
    } catch (e) {
      setBusy(null)
      if (e instanceof Error && /cancel/i.test(e.message)) return
      // Couldn't apply the edits on this phone: the person chooses.
      const ok = await new Promise<boolean>((resolve) => Alert.alert(tr('red.editFailed'), undefined, [
        { text: tr('red.cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: tr('red.sendOriginal'), onPress: () => resolve(true) }
      ], { cancelable: true, onDismiss: () => resolve(false) }))
      if (!ok) return
      next = items
    }
    setBusy(null)
    if (!next) return
    const changed = next.some((x, i) => x !== items[i])
    if (!changed) { reset(); onSend(opts); return }
    pending.current = { items: next, opts }
    onChange(next)
  }

  const setDoc = (d: EditorDoc) => { if (cur) setDocs((all) => ({ ...all, [cur.uri]: d })) }

  const footer = (
    <View collapsable={false}>
      {viewOnce && <Txt size="sm" color="rgba(255,255,255,0.85)" style={{ textAlign: 'center', paddingHorizontal: 24, paddingBottom: 4 }}>{par('par.media.viewOnceOn')}</Txt>}
      {items.length > 1 && (
        <ScrollView horizontal contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingVertical: 6 }} style={{ flexGrow: 0 }}>
          {items.map((it, i) => (
            <Pressable key={`${it.uri}${i}`} onPress={() => setSel(i)} accessibilityRole="button" style={{ width: 52, height: 52, borderRadius: 8, overflow: 'hidden', borderWidth: 2, borderColor: i === sel ? '#fff' : 'transparent', backgroundColor: '#222', alignItems: 'center', justifyContent: 'center' }}>
              {it.type === 'image' ? <Image source={{ uri: it.uri }} style={{ width: '100%', height: '100%' }} /> : <Ionicons name="videocam" size={22} color="#fff" />}
              {docEdited(docs[it.uri]) && <View style={{ position: 'absolute', left: 3, bottom: 3, width: 8, height: 8, borderRadius: 4, backgroundColor: '#FACC15' }} />}
              <Pressable onPress={() => { const next = items.filter((_, j) => j !== i); setSel(0); onChange(next) }} hitSlop={6} style={{ position: 'absolute', top: 2, right: 2, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 9 }}>
                <Ionicons name="close" size={14} color="#fff" />
              </Pressable>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {/* 11 Dec (owner reference): one outlined caption bar - add more · caption · HD · view once - and a big round send. */}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 14, paddingBottom: insets.bottom + 12, paddingTop: 8 }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 58, borderRadius: 29, borderWidth: 1.5, borderColor: EDITOR_LINE, backgroundColor: 'rgba(255,255,255,0.04)', paddingLeft: 8, paddingRight: 6, gap: 4 }}>
          <Pressable onPress={() => { void addMore() }} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr('red.addMore')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <MaterialCommunityIcons name="image-plus" size={26} color="#fff" />
          </Pressable>
          <TextInput value={caption} onChangeText={setCaption} placeholder={par('par.media.caption')} placeholderTextColor="rgba(255,255,255,0.55)" multiline maxLength={4096} accessibilityLabel={par('par.media.caption')}
            style={{ flex: 1, color: '#fff', fontSize: 17, paddingHorizontal: 6, paddingVertical: 12, maxHeight: 120 }} />
          <Pressable onPress={() => setQuality(quality === 'hd' ? 'standard' : 'hd')} hitSlop={4} accessibilityRole="switch" accessibilityState={{ checked: quality === 'hd' }} accessibilityLabel={quality === 'hd' ? tr('red.hdOn') : tr('red.hdOff')}
            style={{ height: 30, minWidth: 34, paddingHorizontal: 6, borderRadius: 8, borderWidth: 1.5, borderColor: quality === 'hd' ? '#fff' : 'rgba(255,255,255,0.45)', backgroundColor: quality === 'hd' ? '#fff' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
            <Txt size="xs" weight="800" color={quality === 'hd' ? '#000' : 'rgba(255,255,255,0.8)'}>{tr('red.hd')}</Txt>
          </Pressable>
          {canViewOnce && (
            <Pressable onPress={() => setViewOnce((v) => !v)} hitSlop={4} accessibilityRole="switch" accessibilityState={{ checked: viewOnce }} accessibilityLabel={par('par.media.viewOnce')}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderStyle: viewOnce ? 'solid' : 'dashed', borderColor: '#fff', backgroundColor: viewOnce ? '#8B5CF6' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                <Txt weight="800" color="#fff">1</Txt>
              </View>
            </Pressable>
          )}
        </View>
        <AccentButton name="send" size={58} iconSize={24} label={par('par.send')} onPress={() => { void send() }} />
      </View>
    </View>
  )

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, backgroundColor: EDITOR_BG }}>
        {cur && info ? (
          <MediaEditor key={cur.uri} media={info} doc={docs[cur.uri] ?? EMPTY_DOC} onDoc={setDoc} purpose="chat"
            hd={quality === 'hd'} onHd={(v) => setQuality(v ? 'hd' : 'standard')} maxVideoMs={null} onClose={close} hideHd
            footer={footer} />
        ) : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>}
        {busy && (
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
            <ActivityIndicator color="#fff" size="large" />
            <Txt color="#fff" weight="700">{busy.label}{busy.p >= 0 ? ` ${busy.p}%` : ''}</Txt>
            {busy.p >= 0 && <Pressable onPress={() => ExiMedia.cancelExport()} accessibilityRole="button" style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)' }}><Txt weight="700" color="#fff">{tr('red.cancel')}</Txt></Pressable>}
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  )
}
