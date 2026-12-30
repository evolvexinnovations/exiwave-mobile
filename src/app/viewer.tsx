import { useEffect, useMemo, useState } from 'react'
import { useExiAvailable } from '../features/exi/useExiAvailable'
import { deleteLocal } from '../features/chat/localMedia'
import { View, Image, Pressable, Animated, PanResponder, Dimensions, Share, StatusBar, Modal, Platform, ToastAndroid, Alert, FlatList, ActivityIndicator, useWindowDimensions } from 'react-native'
import * as MediaLibrary from 'expo-media-library/legacy'
import { namedCopy } from '../features/files/namedCopy'
import { useMessageStore, type ChatMessage } from '../features/chat/messageStore'
import { useTransferMedia } from '../features/chat/attachments'
import { useChatExtras } from '../features/chat/chatExtras'
import { useViewerAction, viewerMenu, type ViewerAction } from '../features/chat/viewerActions'
import { useExiHandoff } from '../features/exi/exiHandoff'
import { useViewer1215T } from '../core/i18n/extra/viewer1215'
import { dateTimeLabel } from '../shared/time'
import { shareNamed } from '../features/files/openInViewer'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { VideoView, useVideoPlayer } from 'expo-video'
import * as Sharing from 'expo-sharing'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../ui/components'
import { useScreenGuard } from '../core/screenGuard'

/**
 * Full-screen viewer for chat media: images (pinch-to-zoom, pan, double-tap to zoom) and videos
 * (native player controls). Opened from a bubble; the file is the local copy so it works offline.
 */
export default function MediaViewer() {
  const router = useRouter()
  const params = useLocalSearchParams<{ uri: string; mime?: string; name?: string; once?: string; tid?: string; fname?: string; ck?: string; mid?: string; who?: string; plain?: string; ids?: string }>()
  const { once, ck, who, plain, ids } = params
  // 29 Dec (tester row 56): opened from an album — swipe left / right through its photos and videos, in order.
  const idList = useMemo<string[]>(() => { try { const v = JSON.parse(ids ?? '[]'); return Array.isArray(v) ? v.map(String) : [] } catch { return [] } }, [ids])
  const convMsgs = useMessageStore((s) => (ck && idList.length > 1 ? s.byConversation[ck] : undefined))
  const pages = useMemo(() => {
    if (idList.length < 2) return []
    const byId = new Map((convMsgs ?? []).map((m) => [m.id, m] as const))
    return idList.map((x) => byId.get(x)).filter((m): m is ChatMessage => !!m && !m.deleted)
  }, [convMsgs, idList])
  const gallery = pages.length > 1 && once !== '1'
  const startPage = Math.max(0, pages.findIndex((m) => m.id === params.mid))
  const [page, setPage] = useState(startPage)
  const [pageUris, setPageUris] = useState<Record<string, string>>({})
  const [zoomed, setZoomed] = useState(false)
  const cur = gallery ? pages[Math.min(page, pages.length - 1)] : null
  const mid = cur ? cur.id : params.mid
  const uri = cur ? (pageUris[cur.id] ?? (cur.id === params.mid ? params.uri : '')) : params.uri
  const mime = cur ? (cur.body.mimeType ?? '') : params.mime
  const name = cur ? (cur.body.fileName ?? '') : params.name
  const fname = cur ? (cur.body.fileName ?? '') : params.fname
  const tid = cur ? (cur.body.transferId ?? '') : params.tid
  // 28 Dec (channel photo / cover): a plain picture — title, Download, Share; no Edit / Sticker / Exi menu.
  const plainPic = plain === '1'
  const v = useViewer1215T()
  const [menuOpen, setMenuOpen] = useState(false)
  // 15 Dec (owner, WhatsApp screenshot): opened from a chat message → its sender + time, Save, Forward and a ⋮ menu.
  const msg = useMessageStore((s) => (ck && mid ? (s.byConversation[ck] ?? []).find((m) => m.id === mid) ?? null : null))
  const starred = useChatExtras((s) => (ck && mid ? (s.starred[ck] ?? []).includes(mid) : false))
  const viewOnce = once === '1'
  // View once: screenshots are always blocked, there's no share button, and the copy is deleted on close.
  useScreenGuard('viewer', viewOnce)
  useEffect(() => () => { if (viewOnce && tid) { try { deleteLocal(tid, fname || undefined) } catch { /* already gone */ } } }, [viewOnce, tid, fname])
  const isVideo = (mime ?? '').startsWith('video/')
  const isImage = !isVideo
  // 30 Dec (owner): "Ask Exi" only for people who have Exi.
  const exiOn = useExiAvailable().shown
  const items = (plainPic ? [] : viewerMenu({ image: isImage, mine: !!msg?.fromMe, hasMessage: !!msg, viewOnce })).filter((k) => exiOn || k !== 'exi')
  const toast = (t: string) => { if (Platform.OS === 'android') ToastAndroid.show(t, ToastAndroid.SHORT); else Alert.alert(t) }
  const back = (action: ViewerAction) => { setMenuOpen(false); if (ck && mid) useViewerAction.getState().request(ck, mid, action); router.back() }
  async function share() {
    try { await shareNamed(uri!, mime, fname || name) } catch { try { if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri!, { mimeType: mime }); else await Share.share({ url: uri! }) } catch { /* dismissed */ } }
  }
  async function saveToPhone() {
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true)
      if (!perm.granted) { toast(v('vw15.saveFailed')); return }
      const named = await namedCopy(uri!, 'save_' + (tid || uri!.split('/').pop() || ''), fname || name || undefined, mime)
      try { await MediaLibrary.saveToLibraryAsync(named.uri) } finally { named.cleanup() }
      toast(v('vw15.saved'))
    } catch { toast(v('vw15.saveFailed')) }
  }
  const pick = (k: string) => {
    if (k === 'share') { setMenuOpen(false); void share(); return }
    if (k === 'star') { setMenuOpen(false); if (ck && mid) useChatExtras.getState().toggleStar(ck, mid); return }
    if (k === 'exi') { setMenuOpen(false); useExiHandoff.getState().give({ uri: uri!, width: msg?.body.width, height: msg?.body.height, mimeType: mime }); router.push('/(tabs)/exi' as never); return }
    back(k as ViewerAction)
  }
  const label = (k: string) => k === 'edit' ? v('vw15.edit') : k === 'share' ? v('vw15.share') : k === 'star' ? v(starred ? 'vw15.unstar' : 'vw15.star') : k === 'show' ? v('vw15.show')
    : k === 'sticker' ? v('vw15.sticker') : k === 'exi' ? v('vw15.exi') : k === 'delete' ? v('vw15.delete') : `${v('vw15.report')} ${who ?? ''}`.trim()
  const icon = (k: string): keyof typeof Ionicons.glyphMap => k === 'edit' ? 'pencil-outline' : k === 'share' ? 'share-social-outline' : k === 'star' ? (starred ? 'star' : 'star-outline') : k === 'show' ? 'chatbox-ellipses-outline'
    : k === 'sticker' ? 'happy-outline' : k === 'exi' ? 'sparkles-outline' : k === 'delete' ? 'trash-outline' : 'thumbs-down-outline'
  const btn = { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center' as const, justifyContent: 'center' as const }
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <StatusBar hidden />
      {gallery
        ? <GalleryPager pages={pages} start={startPage} ck={ck!} page={page} onPage={(i) => { setPage(i); setZoomed(false) }} zoomed={zoomed} onZoom={setZoomed}
            onUri={(id, u) => setPageUris((m) => (m[id] === u ? m : { ...m, [id]: u }))} />
        : isVideo ? <VideoPane uri={uri!} /> : <ZoomImage uri={uri!} />}
      <View style={{ position: 'absolute', top: 36, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back" style={btn}>
          <Ionicons name={msg || plainPic ? 'arrow-back' : 'close'} size={24} color="#fff" />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Txt color="#fff" weight="600" numberOfLines={1}>{msg ? (msg.fromMe ? v('vw15.you') : (who || name || '')) : (name ?? '')}</Txt>
          {!!msg && <Txt color="rgba(255,255,255,0.8)" size="xs" numberOfLines={1}>{dateTimeLabel(msg.sentAt)}</Txt>}
        </View>
        {!viewOnce && <Pressable onPress={() => { void saveToPhone() }} hitSlop={10} accessibilityRole="button" accessibilityLabel={v('vw15.save')} style={btn}>
          <Ionicons name="download-outline" size={22} color="#fff" />
        </Pressable>}
        {plainPic && <Pressable onPress={() => { void share() }} hitSlop={10} accessibilityRole="button" accessibilityLabel={v('vw15.share')} style={btn}>
          <Ionicons name="share-social-outline" size={22} color="#fff" />
        </Pressable>}
        {!viewOnce && !!msg && <Pressable onPress={() => back('forward')} hitSlop={10} accessibilityRole="button" accessibilityLabel={v('vw15.forward')} style={btn}>
          <Ionicons name="arrow-redo-outline" size={22} color="#fff" />
        </Pressable>}
        {items.length > 0 && <Pressable onPress={() => setMenuOpen(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel={v('vw15.more')} style={btn}>
          <Ionicons name="ellipsis-vertical" size={20} color="#fff" />
        </Pressable>}
      </View>
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable onPress={() => setMenuOpen(false)} style={{ flex: 1 }}>
          <View style={{ position: 'absolute', top: 80, right: 12, minWidth: 230, backgroundColor: '#1F2329', borderRadius: 14, paddingVertical: 6, elevation: 10 }}>
            {items.map((k) => (
              <View key={k}>
                {(k === 'delete') && <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.12)', marginVertical: 4 }} />}
                <Pressable onPress={() => pick(k)} accessibilityRole="menuitem" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 18, paddingVertical: 13 }, pressed && { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
                  <Ionicons name={icon(k)} size={22} color={k === 'delete' || k === 'report' ? '#F87171' : '#fff'} />
                  <Txt color={k === 'delete' || k === 'report' ? '#F87171' : '#fff'} weight="600">{label(k)}</Txt>
                </Pressable>
              </View>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  )
}

function VideoPane({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = false; p.play() })
  return <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls allowsPictureInPicture />
}

/** Pinch/pan/double-tap zoom without extra native deps (PanResponder + Animated). */
function ZoomImage({ uri, pager, onZoom }: { uri: string; pager?: boolean; onZoom?: (zoomed: boolean) => void }) {
  const { width, height } = Dimensions.get('window')
  // Created once per image; the gesture code lives in zoomResponder (outside render).
  const [scale] = useState(() => new Animated.Value(1))
  const [tx] = useState(() => new Animated.Value(0))
  const [ty] = useState(() => new Animated.Value(0))
  const [, force] = useState(0)
  const [pan] = useState(() => zoomResponder({ scale, tx, ty, width, height, pager, onToggle: (z) => { force((n) => n + 1); onZoom?.(z) } }))

  return (
    <View style={{ width, flex: 1, alignItems: 'center', justifyContent: 'center' }} {...pan.responder.panHandlers}>
      {/* In an album, a one-finger swipe pages (the list scrolls); double-tap and pinch still zoom. */}
      <Pressable disabled={!pager} onPress={pan.tap} style={{ width, height }}>
        <Animated.Image source={{ uri }} resizeMode="contain" style={{ width, height, transform: [{ translateX: tx }, { translateY: ty }, { scale }] }} />
      </Pressable>
    </View>
  )
}

/** 29 Dec (row 56): the album's items side by side; each page loads its own file. */
function GalleryPager({ pages, start, ck, page, onPage, zoomed, onZoom, onUri }: { pages: ChatMessage[]; start: number; ck: string; page: number; onPage: (i: number) => void; zoomed: boolean; onZoom: (z: boolean) => void; onUri: (id: string, uri: string) => void }) {
  const { width } = useWindowDimensions()
  return (
    <FlatList
      data={pages}
      horizontal
      pagingEnabled
      scrollEnabled={!zoomed}
      showsHorizontalScrollIndicator={false}
      keyExtractor={(m) => m.id}
      initialScrollIndex={start}
      getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
      onMomentumScrollEnd={(e) => { const i = Math.round(e.nativeEvent.contentOffset.x / width); if (i !== page && i >= 0 && i < pages.length) onPage(i) }}
      windowSize={3}
      initialNumToRender={1}
      style={{ flex: 1 }}
      renderItem={({ item, index }) => <GalleryPage msg={item} ck={ck} active={index === page} onZoom={onZoom} onUri={onUri} />}
    />
  )
}

function GalleryPage({ msg, ck, active, onZoom, onUri }: { msg: ChatMessage; ck: string; active: boolean; onZoom: (z: boolean) => void; onUri: (id: string, uri: string) => void }) {
  const { width } = useWindowDimensions()
  const b = msg.body
  const { uri, loading, needsTap, download } = useTransferMedia(b.transferId, b.mimeType, msg.localUri, b.fileName, ck)
  useEffect(() => { if (uri) onUri(msg.id, uri) }, [uri, msg.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const isVideo = (b.mimeType ?? '').startsWith('video/')
  return (
    <View collapsable={false} style={{ width, flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      {uri ? (isVideo ? (active ? <View style={{ width, flex: 1 }}><VideoPane uri={uri} /></View> : <Ionicons name="play-circle" size={64} color="rgba(255,255,255,0.85)" />)
        : <ZoomImage key={uri} uri={uri} pager onZoom={active ? onZoom : undefined} />)
        : needsTap ? <Pressable onPress={download} accessibilityRole="button" hitSlop={12}><Ionicons name="download-outline" size={44} color="#fff" /></Pressable>
        : loading ? <ActivityIndicator color="#fff" /> : <Ionicons name="image-outline" size={44} color="rgba(255,255,255,0.5)" />}
    </View>
  )
}

/** Gesture state for ZoomImage: plain mutable values touched only from gesture callbacks. */
function zoomResponder({ scale, tx, ty, width, height, pager, onToggle }: { scale: Animated.Value; tx: Animated.Value; ty: Animated.Value; width: number; height: number; pager?: boolean; onToggle: (zoomed: boolean) => void }) {
  const st = { scale: 1, tx: 0, ty: 0, startDist: 0, startScale: 1, startTx: 0, startTy: 0, lastTap: 0 }
  const clamp = (s: number) => Math.max(1, Math.min(5, s))
  const dist = (t: readonly { pageX: number; pageY: number }[]) => Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY)
  const springTo = (next: number) => Animated.parallel([Animated.spring(scale, { toValue: next, useNativeDriver: true }), Animated.spring(tx, { toValue: 0, useNativeDriver: true }), Animated.spring(ty, { toValue: 0, useNativeDriver: true })]).start()
  /** Album pages: a tap — two within 280 ms toggle 1× ↔ 2.5×. */
  const tap = () => {
    const now = Date.now()
    if (now - st.lastTap < 280) { const next = st.scale > 1 ? 1 : 2.5; st.scale = next; st.tx = 0; st.ty = 0; springTo(next); st.lastTap = 0; onToggle(next > 1); return }
    st.lastTap = now
  }
  const responder = PanResponder.create({
    // In an album a single finger at 1× belongs to the page swipe; zoomed or two fingers, it's ours.
    onStartShouldSetPanResponder: (e) => !pager || st.scale > 1 || e.nativeEvent.touches.length >= 2,
    onMoveShouldSetPanResponder: (_, g) => g.numberActiveTouches === 2 || ((!pager || st.scale > 1) && (Math.abs(g.dx) > 2 || Math.abs(g.dy) > 2)),
    onPanResponderTerminationRequest: () => !pager || st.scale <= 1,
    onPanResponderGrant: (e) => {
      st.startTx = st.tx; st.startTy = st.ty; st.startScale = st.scale
      const touches = e.nativeEvent.touches
      st.startDist = touches.length >= 2 ? dist(touches) : 0
      const now = Date.now()
      if (touches.length === 1 && now - st.lastTap < 280) {
        // double-tap: toggle 1x ↔ 2.5x
        const next = st.scale > 1 ? 1 : 2.5
        st.scale = next; st.tx = 0; st.ty = 0
        Animated.parallel([Animated.spring(scale, { toValue: next, useNativeDriver: true }), Animated.spring(tx, { toValue: 0, useNativeDriver: true }), Animated.spring(ty, { toValue: 0, useNativeDriver: true })]).start()
        st.lastTap = 0; onToggle(next > 1); return
      }
      st.lastTap = now
    },
    onPanResponderMove: (e, g) => {
      const touches = e.nativeEvent.touches
      if (touches.length >= 2) {
        const d = dist(touches)
        if (st.startDist === 0) { st.startDist = d; st.startScale = st.scale; return }
        st.scale = clamp(st.startScale * (d / st.startDist))
        scale.setValue(st.scale)
      } else if (st.scale > 1) {
        const maxX = (width * (st.scale - 1)) / 2, maxY = (height * (st.scale - 1)) / 2
        st.tx = Math.max(-maxX, Math.min(maxX, st.startTx + g.dx))
        st.ty = Math.max(-maxY, Math.min(maxY, st.startTy + g.dy))
        tx.setValue(st.tx); ty.setValue(st.ty)
      }
    },
    onPanResponderRelease: () => {
      st.startDist = 0
      if (st.scale <= 1.02) { st.scale = 1; st.tx = 0; st.ty = 0; springTo(1) }
      onToggle(st.scale > 1)
    }
  })
  return { responder, tap }
}
