import { useState } from 'react'
import { View, Image, Pressable, Platform, ToastAndroid, Alert } from 'react-native'
import * as MediaLibrary from 'expo-media-library'
import * as Sharing from 'expo-sharing'
import { File, Directory, Paths } from 'expo-file-system'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useExiImageT } from '../../core/i18n/extra/exiImageUi'
import { withSystemDialog } from '../security/systemDialogs'
import { imageAllowance } from './exiImageModel'
import type { AssistantResult } from '../../modules/types'

function toast(msg: string) { if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.SHORT); else Alert.alert(msg) }

/**
 * save()/share() need a real file:// uri (MediaLibrary and the share sheet can't take a data: uri).
 * Image providers commonly return the picture inline as base64 (EXIWAVE_IMAGE_EXTRA_JSON
 * response_format=base64) rather than a hosted URL, so decode it to a cache file first.
 * Never throws; returns null if the uri isn't usable.
 */
async function toFileUri(uri: string, mime: string): Promise<string | null> {
    if (uri.startsWith('file://')) return uri
    if (!uri.startsWith('data:')) return null
    try {
        const comma = uri.indexOf(',')
        if (comma < 0) return null
        const base64 = uri.slice(comma + 1)
        const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg'
        const dir = new Directory(Paths.cache, 'exiwave-exi-images')
        if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
        const file = new File(dir, `exi_${Date.now()}.${ext}`)
        file.write(base64, { encoding: 'base64' })
        return file.uri
    } catch { return null }
}

/** A picture Exi created: shown in the answer bubble, with Save to gallery and Share, and the allowance left. */
export function ExiImageCard({ result }: { result: AssistantResult }) {
  const t = useTheme()
  const xi = useExiImageT()
  const d = (result.data ?? {}) as Record<string, unknown>
  const uri = typeof d.imageUri === 'string' ? d.imageUri : typeof d.imageBase64 === 'string' ? `data:${String(d.mime ?? 'image/png')};base64,${d.imageBase64}` : null
  const [broken, setBroken] = useState(false)
  const allowance = imageAllowance(result)
  if (!uri && !d.imageMissing) return null
  async function save() {
    if (!uri) return
    try {
      const fileUri = await toFileUri(uri, String(d.mime ?? 'image/png'))
      if (!fileUri) throw new Error('no local file')
      const p = await withSystemDialog(() => MediaLibrary.requestPermissionsAsync(true))
      if (!p.granted) throw new Error('denied')
      await MediaLibrary.saveToLibraryAsync(fileUri)
      toast(xi('xi.saved'))
    } catch { toast(xi('xi.saveFailed')) }
  }
  async function share() {
    if (!uri) return
    try {
      const fileUri = await toFileUri(uri, String(d.mime ?? 'image/png'))
      if (!fileUri) return
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(fileUri, { mimeType: String(d.mime ?? 'image/png') })
    } catch { /* closed */ }
  }
  return (
    <View style={{ gap: 8 }}>
      {uri && !broken
        ? <Image source={{ uri }} onError={() => setBroken(true)} accessibilityLabel={typeof d.prompt === 'string' ? d.prompt : undefined}
            style={{ width: '100%', aspectRatio: 1, borderRadius: 16, backgroundColor: t.colors.surfaceAlt }} resizeMode="cover" />
        : <Txt size="sm" muted>{xi('xi.lost')}</Txt>}
      {uri && !broken && (
        <Row gap={8} style={{ flexWrap: 'wrap' }}>
          <Pressable onPress={() => void save()} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, backgroundColor: FEATURE.exi + '22' }, pressed && { opacity: 0.7 }]}>
            <Ionicons name="download-outline" size={16} color={FEATURE.exi} /><Txt size="sm" weight="700" color={FEATURE.exi}>{xi('xi.save')}</Txt>
          </Pressable>
          <Pressable onPress={() => void share()} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, backgroundColor: FEATURE.exi + '22' }, pressed && { opacity: 0.7 }]}>
            <Ionicons name="share-social-outline" size={16} color={FEATURE.exi} /><Txt size="sm" weight="700" color={FEATURE.exi}>{xi('xi.share')}</Txt>
          </Pressable>
        </Row>
      )}
      {allowance && <Txt size="xs" muted>{allowance.left > 0 ? xi('xi.left', { left: allowance.left, limit: allowance.limit }) : xi('xi.none')}</Txt>}
    </View>
  )
}
