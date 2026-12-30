import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Modal, Pressable, Image, PanResponder, StyleSheet, BackHandler, useWindowDimensions, type GestureResponderEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useRsetT } from '../../core/i18n/extra/r1116Settings'
import { clockTime } from '../../shared/time'
import { WallpaperLayer, bubbleShadow, pillColors } from '../chat/WallpaperLayer'
import type { Wallpaper } from '../chat/wallpaper'
import { ValueSlider } from './ValueSlider'
import { applyGesture, frameRect, framingOf, clampDim, MAX_DIM, DEFAULT_FRAMING, type PhotoFraming, type ApplyScope } from './wallpaperFrame'
import { SetChatWallpaper } from './SetChatWallpaper'

type Photo = Extract<Wallpaper, { kind: 'photo' }>

/**
 * WhatsApp-style wallpaper preview / editor, entirely inside ExiWave. The chosen wallpaper fills the
 * screen as a chat background with a date chip and sample incoming/outgoing messages (with times) on
 * top. A photo can be pinched to zoom and dragged to position; a brightness slider dims it.
 *
 * "Set wallpaper" (TC-312): opened from a chat (`askScope`), it first asks — inside this same window — "All chats"
 * or "This chat only (<name>)", and nothing is applied until one is chosen; `onSet` then gets the scope. Opened
 * from Settings there is nothing to ask: it is the default for all chats.
 */
export function WallpaperEditor({ wallpaper, subtitle, askScope, onCancel, onSet }: {
  wallpaper: Wallpaper | null
  subtitle?: string
  askScope?: { chatName: string | null; othersWithOwn: number; share?: boolean } | null
  onCancel: () => void
  onSet: (w: Wallpaper, scope?: ApplyScope) => void
}) {
  return (
    <Modal visible={!!wallpaper} animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      {wallpaper && <EditorBody key={wallpaper.kind === 'photo' ? wallpaper.uri : JSON.stringify(wallpaper)} initial={wallpaper} subtitle={subtitle} askScope={askScope ?? null} onCancel={onCancel} onSet={onSet} />}
    </Modal>
  )
}

function EditorBody({ initial, subtitle, askScope, onCancel, onSet }: { initial: Wallpaper; subtitle?: string; askScope: { chatName: string | null; othersWithOwn: number; share?: boolean } | null; onCancel: () => void; onSet: (w: Wallpaper, scope?: ApplyScope) => void }) {
  const [asking, setAsking] = useState<Wallpaper | null>(null)
  // Back closes the scope choice first, not the whole preview.
  useEffect(() => {
    if (!asking) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setAsking(null); return true })
    return () => sub.remove()
  }, [asking])
  const t = useTheme()
  const tr = useT()
  const rs = useRsetT()
  const insets = useSafeAreaInsets()
  const win = useWindowDimensions()
  const photo: Photo | null = initial.kind === 'photo' ? initial : null
  const [framing, setFraming] = useState<PhotoFraming>(() => (photo ? framingOf(photo) : DEFAULT_FRAMING))
  const [dim, setDim] = useState(() => (photo ? clampDim(photo.dim) : 0))
  const [box, setBox] = useState({ width: win.width, height: win.height })
  const img = photo && photo.iw && photo.ih ? { width: photo.iw, height: photo.ih } : null

  const live = useRef({ framing, box, img })
  useEffect(() => { live.current = { framing, box, img } })
  const start = useRef<{ framing: PhotoFraming; dist: number; dx0: number; dy0: number }>({ framing, dist: 0, dx0: 0, dy0: 0 })

  // eslint-disable-next-line react-hooks/refs -- the refs are read only inside gesture callbacks, never during render
  const pan = useMemo(() => PanResponder.create({
    // 21 Dec (tester row 10: "unable to zoom in or out with two fingers"): claim the touch in the capture phase
    // too, never hand it to Android mid-gesture, and keep it while a second finger lands — on some phones the
    // pinch was taken over by the system as soon as the second finger touched, so only dragging worked.
    onStartShouldSetPanResponder: () => !!live.current.img,
    onStartShouldSetPanResponderCapture: (e) => !!live.current.img && touchCount(e) >= 2,
    onMoveShouldSetPanResponder: () => !!live.current.img,
    onMoveShouldSetPanResponderCapture: (e) => !!live.current.img && touchCount(e) >= 2,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (e: GestureResponderEvent) => { start.current = { framing: live.current.framing, dist: touchDistance(e), dx0: 0, dy0: 0 } },
    onPanResponderMove: (e, g) => {
      const { img: im, box: b } = live.current
      if (!im) return
      const d = touchDistance(e)
      if ((d > 0) !== (start.current.dist > 0)) {
        // A second finger landed or one lifted: continue from where the photo is now, without a jump.
        start.current = { framing: live.current.framing, dist: d, dx0: g.dx, dy0: g.dy }
        return
      }
      const ratio = d > 0 ? d / start.current.dist : 1
      setFraming(applyGesture(b, im, start.current.framing, g.dx - start.current.dx0, g.dy - start.current.dy0, ratio))
    },
    onPanResponderRelease: () => { start.current = { framing: live.current.framing, dist: 0, dx0: 0, dy0: 0 } }
  }), [])

  const draft: Wallpaper = photo ? { ...photo, dim: Math.round(dim * 100) / 100, ...(img ? { zoom: round3(framing.zoom), cx: round3(framing.cx), cy: round3(framing.cy) } : {}) } : initial
  const rect = img ? frameRect(box, img, framing) : null
  const pill = pillColors(draft, t.dark ? 'dark' : 'light')
  const time = clockTime(new Date().toISOString())
  const changed = photo ? (framing.zoom !== 1 || Math.abs(framing.cx - 0.5) > 0.001 || Math.abs(framing.cy - 0.5) > 0.001) : false

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }} onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      {/* The wallpaper, exactly as the chat will draw it; the whole background takes pinch / drag. */}
      <View style={StyleSheet.absoluteFill} {...pan.panHandlers}>
        {photo ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000', overflow: 'hidden' }]}>
            {rect
              ? <Image source={{ uri: photo.uri }} style={{ position: 'absolute', left: rect.left, top: rect.top, width: rect.width, height: rect.height }} resizeMode="cover" />
              : <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
            {dim > 0 && <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${clampDim(dim)})` }]} />}
          </View>
        ) : <WallpaperLayer wallpaper={initial} width={box.width} height={box.height} />}
      </View>

      {/* Header */}
      <LinearGradient pointerEvents="box-none" colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0)']} style={{ paddingTop: insets.top + 6, paddingHorizontal: 8, paddingBottom: 18, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Pressable onPress={onCancel} accessibilityRole="button" accessibilityLabel={rs('rset.wp.cancel')} style={{ padding: 10 }}>
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </Pressable>
        <View style={{ flex: 1 }} pointerEvents="none">
          <Txt weight="800" size="lg" color="#fff">{rs('rset.wp.previewTitle')}</Txt>
          {!!subtitle && <Txt size="sm" color="rgba(255,255,255,0.85)" numberOfLines={1}>{subtitle}</Txt>}
        </View>
        {changed && (
          <Pressable onPress={() => setFraming(DEFAULT_FRAMING)} accessibilityRole="button" style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
            <Txt weight="700" color="#fff">{rs('rset.wp.reset')}</Txt>
          </Pressable>
        )}
      </LinearGradient>

      {/* Sample chat: date chip, an incoming and an outgoing message with times. Touches pass through to the photo. */}
      <View pointerEvents="none" style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 14, gap: 10 }}>
        <View style={{ alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, backgroundColor: pill.bg }}>
          <Txt size="xs" weight="600" color={pill.text}>{rs('rset.wp.today')}</Txt>
        </View>
        <View style={[{ alignSelf: 'flex-start', maxWidth: '78%', backgroundColor: t.colors.bubbleTheirs, borderRadius: 16, borderBottomLeftRadius: 4, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 }, bubbleShadow]}>
          <Txt color={t.colors.bubbleInText}>{tr('appearance.sampleIn')}</Txt>
          <Txt size="xs" color={t.colors.textFaint} style={{ alignSelf: 'flex-end', fontSize: 10, marginTop: 2 }}>{time}</Txt>
        </View>
        <LinearGradient colors={t.colors.bubbleMine} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ alignSelf: 'flex-end', maxWidth: '78%', borderRadius: 16, borderBottomRightRadius: 4, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 }, bubbleShadow]}>
          <Txt color={t.colors.bubbleOutText}>{tr('appearance.sampleOut')}</Txt>
          <View style={{ flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 3, marginTop: 2 }}>
            <Txt size="xs" color="rgba(255,255,255,0.85)" style={{ fontSize: 10 }}>{time}</Txt>
            <Ionicons name="checkmark-done" size={14} color="#7DD3FC" />
          </View>
        </LinearGradient>
        {img && (
          <View style={{ alignSelf: 'center', marginTop: 16, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.45)' }}>
            <Txt size="xs" color="#fff">{rs('rset.wp.hint')}</Txt>
          </View>
        )}
      </View>

      {/* Controls */}
      <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 14, gap: 10, backgroundColor: 'rgba(0,0,0,0.55)' }}>
        {photo && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="sunny-outline" size={16} color="rgba(255,255,255,0.75)" />
            <View style={{ flex: 1 }}>
              <ValueSlider value={1 - dim / MAX_DIM} onChange={(v) => setDim(clampDim((1 - v) * MAX_DIM))} color={FEATURE.chats} trackColor="rgba(255,255,255,0.3)" label={rs('rset.wp.brightness')} />
            </View>
            <Ionicons name="sunny" size={22} color="#fff" />
          </View>
        )}
        <Pressable onPress={() => { if (askScope) setAsking(draft); else onSet(draft) }} accessibilityRole="button"
          style={({ pressed }) => [{ height: 50, borderRadius: 25, backgroundColor: FEATURE.chats, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.85 }]}>
          <Txt weight="800" color="#fff" size="lg">{rs('rset.wp.set')}</Txt>
        </Pressable>
      </View>

      {/* Where it applies — asked here, before anything changes (TC-312). */}
      {/* 22 Dec (owner mockup): the full "Set Chat Wallpaper" screen — both previews, then the choice. */}
      <SetChatWallpaper visible={!!asking && !!askScope} wallpaper={asking} chatName={askScope?.chatName ?? null} share={!!askScope?.share} othersWithOwn={askScope?.othersWithOwn ?? 0}
        onCancel={() => setAsking(null)} onPick={(scope) => { const w = asking; setAsking(null); if (w) onSet(w, scope) }} />
    </View>
  )
}

const round3 = (v: number) => Math.round(v * 1000) / 1000

function touchCount(e: GestureResponderEvent): number {
  return e.nativeEvent.touches?.length ?? 0
}

function touchDistance(e: GestureResponderEvent): number {
  const tt = e.nativeEvent.touches
  if (!tt || tt.length < 2) return 0
  const dx = tt[0].pageX - tt[1].pageX, dy = tt[0].pageY - tt[1].pageY
  return Math.sqrt(dx * dx + dy * dy)
}
