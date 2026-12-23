import { useMemo, useRef, useState } from 'react'
import { View, Pressable, PanResponder, ScrollView, Image } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useREditorT } from '../../core/i18n/extra/r1123Editor'
import { FilteredImage, type EditorMedia } from './EditCanvas'
import {
  previewLayout, rotatedSize, dragCrop, cropForAspect, presetAspect, CROP_PRESETS, FULL_CROP,
  type CropRect, type CropHandle, type CropPreset, type Rotation, type FilterId
} from './editModel'

const HANDLE = 28

/**
 * Crop + rotate (rows 83, 86, 91, 95): the whole turned picture with a crop box — drag the corners or the box,
 * pick a shape (original, square, 4:5, 3:4, 9:16, 16:9), rotate. `stillUri` is used for videos (a frame).
 */
export function CropView({ media, stillUri, rotation, crop, filter, boxW, boxH, onChange, onRotate, onDone, onCancel }: {
  media: EditorMedia; stillUri?: string | null; rotation: Rotation; crop: CropRect; filter: FilterId; boxW: number; boxH: number
  onChange: (c: CropRect) => void; onRotate: () => void; onDone: () => void; onCancel: () => void
}) {
  const t = useTheme()
  const tr = useREditorT()
  const [preset, setPreset] = useState<CropPreset>('original')
  const pad = 20
  const areaW = Math.max(40, boxW - pad * 2)
  const areaH = Math.max(40, boxH - pad * 2)
  const L = previewLayout(media.width, media.height, { rotation, crop: FULL_CROP }, areaW, areaH)
  const turned = rotatedSize(media.width, media.height, rotation)
  const latest = useRef({ crop, preset, L, turned, onChange })
  latest.current = { crop, preset, L, turned, onChange }

  const responders = useMemo(() => {
    const make = (h: CropHandle) => {
      let last = { dx: 0, dy: 0 }
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => { last = { dx: 0, dy: 0 } },
        onPanResponderMove: (_e, g) => {
          const s = latest.current
          const dx = (g.dx - last.dx) / s.L.frameW
          const dy = (g.dy - last.dy) / s.L.frameH
          last = { dx: g.dx, dy: g.dy }
          s.onChange(dragCrop(s.crop, h, dx, dy, presetAspect(s.preset, s.turned.w, s.turned.h), s.turned.w, s.turned.h))
        }
      })
    }
    return { tl: make('tl'), tr: make('tr'), bl: make('bl'), br: make('br'), move: make('move') }
  }, [])

  const choose = (p: CropPreset) => {
    setPreset(p)
    // Original = the whole picture (its own shape); the others = the largest centred box of that shape.
    onChange(p === 'original' ? FULL_CROP : cropForAspect(presetAspect(p) ?? 1, turned.w, turned.h))
  }

  const cx = crop.x * L.frameW, cy = crop.y * L.frameH, cw = crop.w * L.frameW, ch = crop.h * L.frameH
  const shade = 'rgba(0,0,0,0.6)'
  const src = media.kind === 'image' ? media.uri : stillUri
  const label = (p: CropPreset) => (p === 'original' ? tr('red.crop.original') : p === 'square' ? tr('red.crop.square') : p)

  return (
    <View style={{ width: boxW, height: boxH + 104 }}>
      <View style={{ width: boxW, height: boxH }}>
        <View style={{ position: 'absolute', left: pad + L.frameLeft, top: pad + L.frameTop, width: L.frameW, height: L.frameH }}>
          <View style={{ position: 'absolute', left: L.mediaLeft, top: L.mediaTop, width: L.mediaW, height: L.mediaH, transform: [{ rotate: `${rotation}deg` }] }}>
            {src ? (media.kind === 'image' ? <FilteredImage uri={src} filter={filter} width={L.mediaW} height={L.mediaH} /> : <Image source={{ uri: src }} style={{ width: L.mediaW, height: L.mediaH }} resizeMode="stretch" />)
              : <View style={{ width: L.mediaW, height: L.mediaH, backgroundColor: '#222' }} />}
          </View>
          {/* dim outside the box */}
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: L.frameW, height: cy, backgroundColor: shade }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: cy + ch, width: L.frameW, height: Math.max(0, L.frameH - cy - ch), backgroundColor: shade }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: cy, width: cx, height: ch, backgroundColor: shade }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: cx + cw, top: cy, width: Math.max(0, L.frameW - cx - cw), height: ch, backgroundColor: shade }} />
          {/* the box: drag inside to move; thirds grid */}
          <View {...responders.move.panHandlers} style={{ position: 'absolute', left: cx, top: cy, width: cw, height: ch, borderWidth: 2, borderColor: '#fff' }}>
            <View pointerEvents="none" style={{ position: 'absolute', left: cw / 3, top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.4)' }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: (cw * 2) / 3, top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.4)' }} />
            <View pointerEvents="none" style={{ position: 'absolute', top: ch / 3, left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.4)' }} />
            <View pointerEvents="none" style={{ position: 'absolute', top: (ch * 2) / 3, left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.4)' }} />
          </View>
          {([['tl', cx, cy], ['tr', cx + cw, cy], ['bl', cx, cy + ch], ['br', cx + cw, cy + ch]] as const).map(([k, x, y]) => (
            <View key={k} {...responders[k].panHandlers} hitSlop={12}
              style={{ position: 'absolute', left: x - HANDLE / 2, top: y - HANDLE / 2, width: HANDLE, height: HANDLE, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff', borderWidth: 2, borderColor: t.colors.primary }} />
            </View>
          ))}
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingVertical: 8 }}>
        {CROP_PRESETS.map((p) => (
          <Pressable key={p} onPress={() => choose(p)} accessibilityRole="radio" accessibilityState={{ checked: p === preset }}
            style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: p === preset ? '#fff' : 'rgba(255,255,255,0.14)' }}>
            <Txt size="sm" weight="700" color={p === preset ? '#000' : '#fff'}>{label(p)}</Txt>
          </Pressable>
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 10, height: 48 }}>
        <Pressable onPress={onCancel} accessibilityRole="button" style={{ paddingHorizontal: 12, height: 40, justifyContent: 'center' }}><Txt weight="700" color="#fff">{tr('red.cancel')}</Txt></Pressable>
        <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 18 }}>
          <Pressable onPress={onRotate} accessibilityRole="button" accessibilityLabel={tr('red.rotate')} hitSlop={8}><Ionicons name="refresh" size={26} color="#fff" style={{ transform: [{ scaleX: -1 }] }} /></Pressable>
          <Pressable onPress={() => { setPreset('original'); onChange(FULL_CROP) }} accessibilityRole="button" accessibilityLabel={tr('red.reset')} hitSlop={8}><Ionicons name="scan-outline" size={26} color="#fff" /></Pressable>
        </View>
        <Pressable onPress={onDone} accessibilityRole="button" style={{ paddingHorizontal: 16, height: 40, borderRadius: 20, backgroundColor: t.colors.primary, justifyContent: 'center' }}><Txt weight="800" color="#fff">{tr('red.done')}</Txt></Pressable>
      </View>
    </View>
  )
}
