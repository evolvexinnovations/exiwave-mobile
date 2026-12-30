import { Modal, View, Pressable, Alert, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
// SDK 57: the asset helpers live in the legacy entry.
import * as MediaLibrary from 'expo-media-library/legacy'
import { Txt } from '../../ui/components'
import { useT } from '../../core/i18n'
import { StatusMediaPicker } from '../status/StatusMediaPicker'
import { galleryToPicked } from './chatGalleryModel'
import type { GalleryAsset } from '../status/r1116Model'
import type { PickedMedia } from './MediaSendSheet'

/**
 * 2 Dec ("video and camera open as external apps"): the chat Gallery opens ExiWave's own grid of recent photos and
 * videos (the same one as Add status) with a Camera tile for ExiWave's camera. Android's photo picker ("All photos",
 * several at once, no permission needed) is still there for anything else. The pick goes to the usual send preview.
 */
export function ChatGallery({ visible, onClose, onPicked, onCamera, onBrowse }: {
  visible: boolean; onClose: () => void
  /** Every photo / video chosen, in the order they were ticked (17 Dec, tester TC12 — before, only the first came through). */
  onPicked: (m: PickedMedia[]) => void
  onCamera: () => void; onBrowse: () => void
}) {
  const tr = useT()
  const insets = useSafeAreaInsets()
  /** The asset with a file this phone can read (null = gone / unreadable on iOS). */
  async function resolve(g: GalleryAsset): Promise<PickedMedia | null> {
    let uri = g.uri
    try {
      const info = await MediaLibrary.getAssetInfoAsync(g.id, { shouldDownloadFromNetwork: true })
      if (!info) throw new Error('gone')
      if (!uri.startsWith('file:') && !uri.startsWith('content:')) uri = info.localUri ?? uri
    } catch {
      if (Platform.OS === 'ios') return null
    }
    return galleryToPicked({ ...g, uri })
  }
  async function pick(list: GalleryAsset[]) {
    const out = (await Promise.all(list.map(resolve))).filter((m): m is PickedMedia => !!m)
    if (out.length === 0) { Alert.alert(tr('chat.couldNotOpen'), tr('chat.selectImageFailed')); return }
    onPicked(out)
  }
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#0B0B12', paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, paddingVertical: 8 }}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('common.cancel')} style={{ padding: 10 }}>
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
          <Txt weight="800" size="lg" color="#fff" style={{ flex: 1 }}>{tr('chat.attach.gallery')}</Txt>
        </View>
        {visible && <StatusMediaPicker mode="image" tools={[]} onPick={(g) => { void pick([g]) }} onPickMany={(gs) => { void pick(gs) }} onCamera={onCamera} onBrowse={onBrowse} />}
      </View>
    </Modal>
  )
}
