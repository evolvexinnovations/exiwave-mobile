import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Modal, Pressable, Image, PanResponder, ActivityIndicator, useWindowDimensions, type GestureResponderEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from './components'
import { BRAND } from './theme'
import { useUiT } from '../core/i18n/extra/ui'
import { cropRectRect, clampOffsetRect, nextZoomStep, MAX_ZOOM, type RectGeometry } from './cropMath'

/**
 * Square photo crop with clear Cancel and Done buttons (profile and group photos).
 *
 * Replaces the system crop screen from the image picker: on edge-to-edge Android its toolbar — the
 * only place with the "crop"/back actions — could end up hidden or unreadable, leaving people with no
 * visible way to finish or cancel. Drag to move, pinch to zoom; Done crops on the phone and returns a
 * 640 px JPEG.
 */
export type CroppedPhoto = { base64: string; mime: 'image/jpeg'; uri: string }

/**
 * `aspect` (width / height, default 1 = round photo) gives a rectangular frame — the community cover banner
 * uses 3:1. `outputWidth` is the saved width (default 640). `title`/`hint` replace the default texts.
 */
export function PhotoCropper({ source, onCancel, onDone, aspect = 1, outputWidth = 640, title, hint }: {
  source: { uri: string; width: number; height: number } | null
  onCancel: () => void
  onDone: (photo: CroppedPhoto) => void
  aspect?: number
  outputWidth?: number
  title?: string
  hint?: string
}) {
  const u = useUiT()
  const insets = useSafeAreaInsets()
  const { width: screenW } = useWindowDimensions()
  const frameW = aspect === 1 ? Math.min(screenW - 32, 420) : Math.min(screenW - 24, 720)
  const frameH = Math.round(frameW / aspect)
  const [view, setView] = useState({ zoom: 1, tx: 0, ty: 0 })
  const [busy, setBusy] = useState(false)
  const geo: RectGeometry | null = source ? { imageW: source.width, imageH: source.height, frameW, frameH } : null
  const live = useRef(view)
  useEffect(() => { live.current = view }, [view])
  // 17 Dec (tester TC31/TC35): pinch works step by step from the LAST touch positions, so lifting or adding a
  // finger never snaps the zoom back (it used to jump to the zoom from before the pinch), and the photo
  // follows the fingers' midpoint while pinching.
  const last = useRef<{ n: number; dist: number; cx: number; cy: number }>({ n: 0, dist: 0, cx: 0, cy: 0 })
  const geoRef = useRef(geo)
  geoRef.current = geo

  function apply(zoom: number, tx: number, ty: number) {
    const g = geoRef.current
    if (!g) return
    const z = Math.min(MAX_ZOOM, Math.max(1, zoom))
    const c = clampOffsetRect(g, z, tx, ty)
    live.current = { zoom: z, tx: c.tx, ty: c.ty }
    setView(live.current)
  }

  // eslint-disable-next-line react-hooks/refs -- the refs are read only inside gesture callbacks, never during render
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e: GestureResponderEvent) => { last.current = touchInfo(e) },
    onPanResponderMove: (e: GestureResponderEvent) => {
      const now = touchInfo(e)
      const prev = last.current
      last.current = now
      if (now.n !== prev.n) return // a finger landed or lifted: new baseline, no jump
      const v = live.current
      const zoom = now.n >= 2 && prev.dist > 0 ? v.zoom * (now.dist / prev.dist) : v.zoom
      apply(zoom, v.tx + (now.cx - prev.cx), v.ty + (now.cy - prev.cy))
    },
    onPanResponderRelease: () => { last.current = { n: 0, dist: 0, cx: 0, cy: 0 } }
  }), []) // eslint-disable-line react-hooks/exhaustive-deps

  /** The − / + buttons and the slider steps (for people who can't or don't want to pinch). */
  const stepZoom = (dir: 1 | -1) => { const v = live.current; apply(nextZoomStep(v.zoom, dir), v.tx, v.ty) }

  async function done() {
    if (!source || !geo || busy) return
    setBusy(true)
    try {
      const r = cropRectRect(geo, view.zoom, view.tx, view.ty)
      const ctx = ImageManipulator.manipulate(source.uri).crop(r).resize({ width: Math.min(outputWidth, Math.round(r.width)) })
      const img = await ctx.renderAsync()
      const out = await img.saveAsync({ base64: true, compress: 0.8, format: SaveFormat.JPEG })
      if (out.base64) onDone({ base64: out.base64, mime: 'image/jpeg', uri: out.uri })
    } catch { onCancel() } finally { setBusy(false); setView({ zoom: 1, tx: 0, ty: 0 }) }
  }

  function cancel() { setView({ zoom: 1, tx: 0, ty: 0 }); onCancel() }

  const scale = geo ? Math.max(frameW / geo.imageW, frameH / geo.imageH) * view.zoom : 1
  return (
    <Modal visible={!!source} animationType="fade" onRequestClose={cancel} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 12 }}>
          <Txt color="#fff" weight="700" size="lg" style={{ textAlign: 'center' }}>{title ?? u('ui.cropTitle')}</Txt>
          <Txt color="rgba(255,255,255,0.7)" size="sm" style={{ textAlign: 'center', marginTop: 4 }}>{hint ?? u('ui.cropHint')}</Txt>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} {...pan.panHandlers}>
          {source && geo && (
            <View style={{ width: frameW, height: frameH, overflow: 'hidden', borderRadius: aspect === 1 ? frameW / 2 : 14, borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' }}>
              <Image source={{ uri: source.uri }}
                style={{ position: 'absolute', width: geo.imageW * scale, height: geo.imageH * scale, left: (frameW - geo.imageW * scale) / 2 + view.tx, top: (frameH - geo.imageH * scale) / 2 + view.ty }} />
            </View>
          )}
        </View>
        {/* 17 Dec (TC31/TC35): − / + zoom, with how far in you are. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, paddingTop: 8 }}>
          <Pressable onPress={() => stepZoom(-1)} disabled={view.zoom <= 1} hitSlop={8} accessibilityRole="button" accessibilityLabel={u('ui.zoomOut')}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center', opacity: view.zoom <= 1 ? 0.4 : 1 }}>
            <Ionicons name="remove" size={24} color="#fff" />
          </Pressable>
          <View style={{ width: 150, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)' }}>
            <View style={{ width: `${Math.round(((view.zoom - 1) / (MAX_ZOOM - 1)) * 100)}%`, height: 4, borderRadius: 2, backgroundColor: '#fff' }} />
          </View>
          <Pressable onPress={() => stepZoom(1)} disabled={view.zoom >= MAX_ZOOM} hitSlop={8} accessibilityRole="button" accessibilityLabel={u('ui.zoomIn')}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center', opacity: view.zoom >= MAX_ZOOM ? 0.4 : 1 }}>
            <Ionicons name="add" size={24} color="#fff" />
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 20 }}>
          <Pressable onPress={cancel} disabled={busy} accessibilityRole="button" style={{ minHeight: 48, minWidth: 96, justifyContent: 'center', paddingHorizontal: 12 }}>
            <Txt color="#fff" weight="700" size="lg">{u('ui.cancel')}</Txt>
          </Pressable>
          <Pressable onPress={() => void done()} disabled={busy} accessibilityRole="button"
            style={{ minHeight: 48, minWidth: 110, borderRadius: 24, backgroundColor: BRAND.violet, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 }}>
            {busy ? <ActivityIndicator color="#fff" /> : <Txt color="#fff" weight="800" size="lg">{u('ui.done')}</Txt>}
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

/** How many fingers, how far apart the first two are, and their midpoint. */
function touchInfo(e: GestureResponderEvent): { n: number; dist: number; cx: number; cy: number } {
  const t = e.nativeEvent.touches ?? []
  if (t.length === 0) return { n: 0, dist: 0, cx: e.nativeEvent.pageX, cy: e.nativeEvent.pageY }
  if (t.length === 1) return { n: 1, dist: 0, cx: t[0].pageX, cy: t[0].pageY }
  const dx = t[0].pageX - t[1].pageX, dy = t[0].pageY - t[1].pageY
  return { n: 2, dist: Math.sqrt(dx * dx + dy * dy), cx: (t[0].pageX + t[1].pageX) / 2, cy: (t[0].pageY + t[1].pageY) / 2 }
}
