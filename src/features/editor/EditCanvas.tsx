import { memo, useMemo, useRef, useState } from 'react'
import { View, Image, Text, PanResponder, type GestureResponderEvent, type PanResponderGestureState } from 'react-native'
import Svg, { Path, Filter, FeColorMatrix, Image as SvgImage } from 'react-native-svg'
import { VideoView, type VideoPlayer } from 'expo-video'
import {
  previewLayout, strokePath, colorMatrix20, addPoint, moveOverlay, scaleOverlay, rotateOverlay, pinchStep, overlayId,
  type EditState, type Overlay, type FilterId, type StrokeOverlay, flipCropH } from './editModel'

export type EditorMedia = { kind: 'image' | 'video'; uri: string; width: number; height: number; durationMs?: number; size?: number; mimeType?: string | null; fileName?: string | null }

/** A photo with a colour-matrix filter (SVG feColorMatrix — the same 4×5 matrix the native renderer uses). */
export const FilteredImage = memo(function FilteredImage({ uri, filter, width, height }: { uri: string; filter: FilterId; width: number; height: number }) {
  const fid = useMemo(() => `exiflt${Math.random().toString(36).slice(2, 9)}`, [])
  if (filter === 'original') return <Image source={{ uri }} style={{ width, height }} resizeMode="stretch" />
  return (
    <Svg width={width} height={height}>
      <Filter id={fid} x="0" y="0" width="100%" height="100%">
        <FeColorMatrix type="matrix" values={colorMatrix20(filter)} />
      </Filter>
      <SvgImage href={{ uri }} x={0} y={0} width={width} height={height} preserveAspectRatio="none" filter={`url(#${fid})`} />
    </Svg>
  )
})

/** Rough live tint while a video plays (the exact filter is applied by the encoder; a paused frame shows it exactly). */
export function filterTint(filter: FilterId): { color: string; opacity: number } | null {
  switch (filter) {
    case 'warm': return { color: '#FF9A3C', opacity: 0.14 }
    case 'cool': return { color: '#3CA0FF', opacity: 0.14 }
    case 'sepia': return { color: '#A0702A', opacity: 0.3 }
    case 'fade': return { color: '#FFFFFF', opacity: 0.12 }
    case 'drama': case 'noir': return { color: '#000000', opacity: 0.18 }
    case 'mono': return { color: '#808080', opacity: 0.35 }
    case 'vivid': case 'pop': return { color: '#FF2D7A', opacity: 0.06 }
    default: return null
  }
}

/**
 * The edited picture laid out like the output file: the frame (rotation + crop applied) fitted in a box, the media
 * inside it (photo with its filter, or the live video), and the overlays on top. `still` (a frame of a paused video)
 * is drawn over the video with the exact filter.
 */
export function MediaFrame({ media, edit, boxW, boxH, player, still, children, rounded }: {
  media: EditorMedia; edit: EditState; boxW: number; boxH: number; player?: VideoPlayer | null; still?: string | null
  /** 11 Dec: the send screen's card look - rounded corners and a thin violet edge. */
  rounded?: boolean
  children?: (frame: { w: number; h: number }) => React.ReactNode
}) {
  // 28 Dec (tester row 14): a flipped picture — lay out the same part of the un-mirrored photo, then mirror the frame.
  const L = previewLayout(media.width, media.height, edit.flipH ? { ...edit, crop: flipCropH(edit.crop) } : edit, boxW, boxH)
  const tint = media.kind === 'video' ? filterTint(edit.filter) : null
  const mediaStyle = { position: 'absolute' as const, left: L.mediaLeft, top: L.mediaTop, width: L.mediaW, height: L.mediaH, transform: [{ rotate: `${edit.rotation}deg` }] }
  return (
    <View style={{ position: 'absolute', left: L.frameLeft, top: L.frameTop, width: L.frameW, height: L.frameH, overflow: 'hidden', backgroundColor: '#000', ...(rounded ? { borderRadius: 22 } : null) }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: L.frameW, height: L.frameH, transform: [{ scaleX: edit.flipH ? -1 : 1 }] }}>
      <View style={{ position: 'absolute', left: L.turnedLeft, top: L.turnedTop, width: L.turnedW, height: L.turnedH }}>
        {media.kind === 'image' ? (
          <View style={mediaStyle}><FilteredImage uri={media.uri} filter={edit.filter} width={L.mediaW} height={L.mediaH} /></View>
        ) : (
          <View style={mediaStyle}>
            {player ? <VideoView player={player} style={{ width: L.mediaW, height: L.mediaH }} contentFit="fill" nativeControls={false} surfaceType="textureView" /> : null}
            {still && edit.filter !== 'original' ? (
              <View style={{ position: 'absolute', left: 0, top: 0 }}><FilteredImage uri={still} filter={edit.filter} width={L.mediaW} height={L.mediaH} /></View>
            ) : tint ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: tint.color, opacity: tint.opacity }} /> : null}
          </View>
        )}
      </View>
      </View>
      {children?.({ w: L.frameW, h: L.frameH })}
      {/* the edge is drawn on top (not as a border) so it doesn't shift the picture or the drawing coordinates */}
      {rounded && <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(167,139,250,0.45)' }} />}
    </View>
  )
}

/** Read-only overlays (drawing, text, stickers) for a frame of w × h. */
export function OverlayView({ overlays, w, h }: { overlays: Overlay[]; w: number; h: number }) {
  const strokes = overlays.filter((o): o is StrokeOverlay => o.type === 'path')
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }}>
      {strokes.length > 0 && (
        <Svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }}>
          {strokes.map((s) => <Path key={s.id} d={strokePath(s.points, w, h)} stroke={s.color} strokeWidth={Math.max(1, s.width * w)} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
        </Svg>
      )}
      {overlays.map((o) => (o.type === 'path' ? null : <Placed key={o.id} o={o} w={w} h={h} selected={false} />))}
    </View>
  )
}

/** One text / emoji / image overlay, centred on its (x, y). */
function Placed({ o, w, h, selected }: { o: Exclude<Overlay, StrokeOverlay>; w: number; h: number; selected: boolean }) {
  const [size, setSize] = useState({ w: 0, h: 0 })
  const maxW = w * 0.9
  let body: React.ReactNode
  if (o.type === 'image') {
    const iw = o.w * w
    body = <Image source={{ uri: o.uri || o.remote }} style={{ width: iw, height: iw * o.aspect }} resizeMode="contain" />
  } else if (o.type === 'emoji') {
    const fs = o.size * w
    body = <Text allowFontScaling={false} style={{ fontSize: fs, lineHeight: fs * 1.2, color: o.color ?? '#fff', includeFontPadding: false, textAlign: 'center' }}>{o.text}</Text>
  } else {
    const fs = o.size * w
    const bg = o.bg === 'solid' ? o.bgColor : o.bg === 'soft' ? 'rgba(0,0,0,0.55)' : 'transparent'
    body = (
      <View style={{ maxWidth: maxW, backgroundColor: bg, borderRadius: fs * 0.28, paddingHorizontal: o.bg === 'none' ? 0 : fs * 0.3, paddingVertical: o.bg === 'none' ? 0 : fs * 0.12 }}>
        <Text allowFontScaling={false} style={{ fontSize: fs, color: o.color, fontWeight: '700', textAlign: 'center', includeFontPadding: false,
          ...(o.bg === 'none' ? { textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } } : {}) }}>{o.text}</Text>
      </View>
    )
  }
  return (
    <View onLayout={(e) => { const l = e.nativeEvent.layout; if (Math.abs(l.width - size.w) > 0.5 || Math.abs(l.height - size.h) > 0.5) setSize({ w: l.width, h: l.height }) }}
      style={{ position: 'absolute', left: o.x * w - size.w / 2, top: o.y * h - size.h / 2, opacity: size.w ? 1 : 0,
        transform: o.rotation ? [{ rotate: `${o.rotation}deg` }] : undefined,
        borderWidth: selected ? 1.5 : 0, borderColor: '#fff', borderStyle: 'dashed', borderRadius: 6, padding: selected ? 2 : 0 }}>
      {body}
    </View>
  )
}

const touchDist = (e: GestureResponderEvent) => {
  const t = e.nativeEvent.touches
  if (!t || t.length < 2) return 0
  return Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY)
}
/** Angle (degrees) of the line between the first two fingers. */
const touchAngle = (e: GestureResponderEvent) => {
  const t = e.nativeEvent.touches
  if (!t || t.length < 2) return 0
  return (Math.atan2(t[1].pageY - t[0].pageY, t[1].pageX - t[0].pageX) * 180) / Math.PI
}

/**
 * Interactive overlays. `drawing`: a finger draws a stroke (colour/brush). Otherwise: drag an overlay to move it,
 * pinch to resize, tap to select (then the editor shows Delete / Edit); tap empty space to deselect.
 */
export function OverlayEditor({ overlays, w, h, drawing, color, brush, selectedId, onSelect, onChange, onTapText }: {
  overlays: Overlay[]; w: number; h: number; drawing: boolean; color: string; brush: number
  selectedId: string | null; onSelect: (id: string | null) => void; onChange: (next: Overlay[]) => void; onTapText: (id: string) => void
}) {
  const [live, setLive] = useState<number[] | null>(null)
  const pts = useRef<number[]>([])
  // Page position of the frame's top-left, taken when the finger lands (move events' locationX is unreliable on Android).
  const origin = useRef({ x: 0, y: 0 })
  const latest = useRef({ overlays, w, h, color, brush, onChange, onSelect, onTapText, selectedId })
  latest.current = { overlays, w, h, color, brush, onChange, onSelect, onTapText, selectedId }
  // `id` null = a finger landed beside the stickers: a second finger then pinches the SELECTED one (15 Dec, TC9).
  const drag = useRef<{ id: string | null; lastDx: number; lastDy: number; dist: number; angle: number; moved: boolean } | null>(null)

  /** Topmost movable overlay under (x, y) px, using a generous box around its centre. */
  const hit = (x: number, y: number): Overlay | null => {
    const { overlays: list, w: fw, h: fh } = latest.current
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i]
      if (o.type === 'path') continue
      const half = o.type === 'image' ? (o.w * fw) / 2 : Math.max(24, (o.size * fw) * (o.type === 'text' ? Math.min(6, Math.max(1.5, o.text.length * 0.3)) : 0.8))
      const halfH = o.type === 'image' ? (o.w * fw * o.aspect) / 2 : Math.max(24, o.size * fw * 0.9 * Math.max(1, o.type === 'text' ? o.text.split('\n').length : 1))
      if (Math.abs(x - o.x * fw) <= half + 12 && Math.abs(y - o.y * fh) <= halfH + 12) return o
    }
    return null
  }

  const drawResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => {
      const { w: fw, h: fh } = latest.current
      const n = e.nativeEvent
      origin.current = { x: n.pageX - n.locationX, y: n.pageY - n.locationY }
      pts.current = addPoint([], n.locationX / fw, n.locationY / fh)
      setLive(pts.current)
    },
    onPanResponderMove: (e) => {
      const { w: fw, h: fh } = latest.current
      const next = addPoint(pts.current, (e.nativeEvent.pageX - origin.current.x) / fw, (e.nativeEvent.pageY - origin.current.y) / fh)
      if (next !== pts.current) { pts.current = next; setLive(next) }
    },
    onPanResponderRelease: () => {
      const L = latest.current
      if (pts.current.length >= 2) L.onChange([...L.overlays, { type: 'path', id: overlayId('p'), color: L.color, width: L.brush, points: pts.current }])
      pts.current = []
      setLive(null)
    },
    onPanResponderTerminate: () => { pts.current = []; setLive(null) }
  }), [])

  const moveResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: (e) => !!hit(e.nativeEvent.locationX, e.nativeEvent.locationY) || !!latest.current.selectedId,
    onMoveShouldSetPanResponder: (e, g: PanResponderGestureState) => (!!drag.current && (Math.abs(g.dx) > 2 || Math.abs(g.dy) > 2)) || (touchDist(e) > 0 && !!latest.current.selectedId),
    // 15 Dec (tester TC9: "pinch-to-zoom is not working"): never hand a pinch over to the screen around the editor
    // (the frame's tap-to-deselect / the sheet), which used to take the gesture as soon as the second finger moved.
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (e) => {
      const o = hit(e.nativeEvent.locationX, e.nativeEvent.locationY)
      if (!o) {
        // Beside the stickers: keep the selection for now — a second finger pinches it; a plain tap deselects on release.
        drag.current = latest.current.selectedId ? { id: null, lastDx: 0, lastDy: 0, dist: touchDist(e), angle: touchAngle(e), moved: false } : null
        if (!drag.current) latest.current.onSelect(null)
        return
      }
      drag.current = { id: o.id, lastDx: 0, lastDy: 0, dist: touchDist(e), angle: touchAngle(e), moved: false }
      latest.current.onSelect(o.id)
    },
    onPanResponderMove: (e, g) => {
      const d = drag.current
      if (!d) return
      const L = latest.current
      const dist = touchDist(e)
      const angle = touchAngle(e)
      // Two fingers anywhere: the sticker under the first finger, or the selected one.
      const target = d.id ?? (dist > 0 ? L.selectedId : null)
      if (!target) return
      let list = L.overlays
      if (dist > 0 && d.dist > 0) {
        // Two fingers: resize (pinch) and turn (twist).
        const step = pinchStep({ dist: d.dist, angle: d.angle }, { dist, angle })
        if (step.scale !== 1 || step.turn !== 0) {
          list = list.map((o) => (o.id === target ? rotateOverlay(step.scale !== 1 ? scaleOverlay(o, step.scale) : o, step.turn) : o))
          d.moved = true
        }
        d.dist = dist; d.angle = angle
        // The fingers' centre moving would drag the sticker too; while pinching only size and angle change.
        d.lastDx = g.dx; d.lastDy = g.dy
      } else {
        if (dist > 0) { d.dist = dist; d.angle = angle }
        if (d.id === null) return
        const ddx = (g.dx - d.lastDx) / L.w
        const ddy = (g.dy - d.lastDy) / L.h
        d.lastDx = g.dx; d.lastDy = g.dy
        if (Math.abs(g.dx) > 3 || Math.abs(g.dy) > 3) d.moved = true
        if (ddx || ddy) list = list.map((o) => (o.id === target ? moveOverlay(o, ddx, ddy) : o))
      }
      if (list !== L.overlays) L.onChange(list)
    },
    onPanResponderRelease: () => {
      const d = drag.current
      drag.current = null
      if (!d) return
      // A tap beside the stickers deselects (as before); a pinch there keeps the selection.
      if (d.id === null) { if (!d.moved) latest.current.onSelect(null); return }
      if (d.moved) return
      const o = latest.current.overlays.find((x) => x.id === d.id)
      // A tap on text opens it for editing.
      if (o?.type === 'text') latest.current.onTapText(o.id)
    },
    onPanResponderTerminate: () => { drag.current = null }
  }), [])

  const strokes = overlays.filter((o): o is StrokeOverlay => o.type === 'path')
  return (
    <View style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }} {...(drawing ? drawResponder.panHandlers : moveResponder.panHandlers)}>
      <Svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
        {strokes.map((s) => <Path key={s.id} d={strokePath(s.points, w, h)} stroke={s.color} strokeWidth={Math.max(1, s.width * w)} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
        {live && <Path d={strokePath(live, w, h)} stroke={color} strokeWidth={Math.max(1, brush * w)} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
      </Svg>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }}>
        {overlays.map((o) => (o.type === 'path' ? null : <Placed key={o.id} o={o} w={w} h={h} selected={o.id === selectedId} />))}
      </View>
    </View>
  )
}
