import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Modal, Pressable, Image, PanResponder, ActivityIndicator, Alert, useWindowDimensions, type GestureResponderEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as ImagePicker from 'expo-image-picker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { File, Directory, Paths } from 'expo-file-system'
import * as Crypto from 'expo-crypto'
import { Txt } from '../../ui/components'
import { BRAND } from '../../ui/theme'
import { cropRect, clampOffset, type CropGeometry } from '../../ui/cropMath'
import { useR8T, r8Now } from '../../core/i18n/extra/round8more'
import { useChatExtras } from '../chat/chatExtras'
import { STICKER_SIZE, STICKER_QUALITIES, STICKER_MAX_BYTES, squareCrop, stickerId, stickerFileName, pickQuality } from './stickerModel'
import { bytesToHex } from '../security/secretCodeModel'

/** Where made stickers live (app-private, kept until the sticker is removed or the app uninstalled). */
function stickerDir(): Directory {
  const d = new Directory(Paths.document, 'exiwave-stickers')
  try { if (!d.exists) d.create({ intermediates: true }) } catch { /* exists */ }
  return d
}

/** Pick a photo for a new sticker (null = cancelled / no permission). */
export async function pickStickerPhoto(): Promise<{ uri: string; width: number; height: number } | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!perm.granted) { Alert.alert(r8Now('r8.sk.create'), r8Now('r8.sk.perm')); return null }
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false })
  if (r.canceled || !r.assets?.[0]) return null
  const a = r.assets[0]
  return { uri: a.uri, width: a.width, height: a.height }
}

/** Crop → 512×512 WebP (smallest quality that fits 100 KB) → "My stickers". */
async function makeSticker(source: { uri: string; width: number; height: number }, rect: ReturnType<typeof cropRect>): Promise<string> {
  const crop = squareCrop(rect, source.width, source.height)
  const img = await ImageManipulator.manipulate(source.uri).crop(crop).resize({ width: STICKER_SIZE, height: STICKER_SIZE }).renderAsync()
  const tries: { q: number; bytes: number; uri: string }[] = []
  for (const q of STICKER_QUALITIES) {
    const out = await img.saveAsync({ format: SaveFormat.WEBP, compress: q })
    const bytes = new File(out.uri).size ?? 0
    tries.push({ q, bytes, uri: out.uri })
    if (bytes <= STICKER_MAX_BYTES) break
  }
  const chosen = tries.find((x) => x.q === pickQuality(tries)) ?? tries[tries.length - 1]
  const id = stickerId(Date.now(), bytesToHex(Crypto.getRandomBytes(4)))
  const dest = new File(stickerDir(), stickerFileName(id))
  await new File(chosen.uri).copy(dest, { overwrite: true })
  useChatExtras.getState().saveSticker({ id, uri: dest.uri, width: STICKER_SIZE, height: STICKER_SIZE, savedAt: new Date().toISOString(), made: true })
  return id
}

/**
 * Square crop screen for a new sticker: drag to move, pinch to zoom, Save makes a 512×512 WebP in
 * "My stickers". (A burned-in text caption would need a view-capture library, which isn't included.)
 */
export function StickerMaker({ source, onClose, onSaved }: { source: { uri: string; width: number; height: number } | null; onClose: () => void; onSaved?: (id: string) => void }) {
  const r8 = useR8T()
  const insets = useSafeAreaInsets()
  const { width: screenW } = useWindowDimensions()
  const frame = Math.min(screenW - 32, 420)
  const [view, setView] = useState({ zoom: 1, tx: 0, ty: 0 })
  const [busy, setBusy] = useState(false)
  const geo: CropGeometry | null = source ? { imageW: source.width, imageH: source.height, frame } : null
  const live = useRef(view)
  useEffect(() => { live.current = view }, [view])
  const start = useRef({ zoom: 1, tx: 0, ty: 0, dist: 0 })

  // eslint-disable-next-line react-hooks/refs -- the refs are read only inside gesture callbacks, never during render
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e: GestureResponderEvent) => { start.current = { ...live.current, dist: touchDistance(e) } },
    onPanResponderMove: (e, g) => {
      if (!geo) return
      const d = touchDistance(e)
      let zoom = start.current.zoom
      if (d > 0 && start.current.dist > 0) zoom = Math.min(4, Math.max(1, start.current.zoom * (d / start.current.dist)))
      else if (d > 0) start.current.dist = d
      const { tx, ty } = clampOffset(geo, zoom, start.current.tx + g.dx, start.current.ty + g.dy)
      setView({ zoom, tx, ty })
    }
  }), [geo?.imageW, geo?.imageH, geo?.frame]) // eslint-disable-line react-hooks/exhaustive-deps

  function close() { setView({ zoom: 1, tx: 0, ty: 0 }); onClose() }
  async function save() {
    if (!source || !geo || busy) return
    setBusy(true)
    try {
      const id = await makeSticker(source, cropRect(geo, view.zoom, view.tx, view.ty))
      setView({ zoom: 1, tx: 0, ty: 0 })
      onSaved?.(id)
      Alert.alert(r8('r8.sk.saved'))
    } catch { Alert.alert(r8('r8.sk.create'), r8('r8.sk.failed')) } finally { setBusy(false) }
  }

  const scale = geo ? Math.max(frame / geo.imageW, frame / geo.imageH) * view.zoom : 1
  return (
    <Modal visible={!!source} animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 12 }}>
          <Txt color="#fff" weight="700" size="lg" style={{ textAlign: 'center' }}>{r8('r8.sk.create')}</Txt>
          <Txt color="rgba(255,255,255,0.7)" size="sm" style={{ textAlign: 'center', marginTop: 4 }}>{r8('r8.sk.hint')}</Txt>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} {...pan.panHandlers}>
          {source && geo && (
            <View style={{ width: frame, height: frame, overflow: 'hidden', borderRadius: 24, borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' }}>
              <Image source={{ uri: source.uri }}
                style={{ position: 'absolute', width: geo.imageW * scale, height: geo.imageH * scale, left: (frame - geo.imageW * scale) / 2 + view.tx, top: (frame - geo.imageH * scale) / 2 + view.ty }} />
            </View>
          )}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 20 }}>
          <Pressable onPress={close} disabled={busy} accessibilityRole="button" style={{ minHeight: 48, minWidth: 96, justifyContent: 'center', paddingHorizontal: 12 }}>
            <Txt color="#fff" weight="700" size="lg">{r8('r8.sk.cancel')}</Txt>
          </Pressable>
          <Pressable onPress={() => void save()} disabled={busy} accessibilityRole="button"
            style={{ minHeight: 48, minWidth: 130, borderRadius: 24, backgroundColor: BRAND.violet, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 }}>
            {busy ? <ActivityIndicator color="#fff" /> : <Txt color="#fff" weight="800" size="lg">{r8('r8.sk.save')}</Txt>}
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

function touchDistance(e: GestureResponderEvent): number {
  const t = e.nativeEvent.touches
  if (!t || t.length < 2) return 0
  const dx = t[0].pageX - t[1].pageX, dy = t[0].pageY - t[1].pageY
  return Math.sqrt(dx * dx + dy * dy)
}
