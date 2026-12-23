import { Modal, View, Image, Pressable } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from './components'
import { useT } from '../core/i18n'

/**
 * 17 Dec (tester TC32/TC33): "Show cover photo" / "Show profile photo" — the whole picture on black, at its own
 * shape (nothing cut off). Works inside other modals (the Circle form is one), unlike a pushed screen.
 */
export function ImagePreview({ uri, title, onClose }: { uri: string | null; title?: string; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const tr = useT()
  return (
    <Modal visible={!!uri} animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent={false}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: insets.top + 8, paddingHorizontal: 8, paddingBottom: 8 }}>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr('common.close')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="close" size={26} color="#fff" />
          </Pressable>
          {!!title && <Txt color="#fff" weight="700" size="lg" numberOfLines={1} style={{ flex: 1 }}>{title}</Txt>}
        </View>
        {uri && <Image source={{ uri }} resizeMode="contain" accessibilityIgnoresInvertColors style={{ flex: 1, width: '100%', marginBottom: insets.bottom + 16 }} />}
      </View>
    </Modal>
  )
}
