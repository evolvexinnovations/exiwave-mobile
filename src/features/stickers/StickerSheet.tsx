import { Modal, Pressable, View, Image, Text } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useSticker1215T } from '../../core/i18n/extra/sticker1215'

/**
 * 15 Dec (owner, WhatsApp screenshot): long-pressing a sticker in a chat opens this sheet — the sticker big,
 * then Add to favourites · Edit · Create your own (and Select message, for reply / forward / delete).
 */
export function StickerSheet({ visible, uri, emoji, favourite, onClose, onFavourite, onEdit, onCreate, onSelect }: {
  visible: boolean; uri: string | null; emoji?: string | null; favourite: boolean
  onClose: () => void; onFavourite: () => void; onEdit?: () => void; onCreate: () => void; onSelect: () => void
}) {
  const t = useTheme()
  const s = useSticker1215T()
  const insets = useSafeAreaInsets()
  const item = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, disabled?: boolean) => (
    <Pressable key={label} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 16, opacity: disabled ? 0.55 : 1 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={18}><Ionicons name={icon} size={24} color={t.colors.text} /><Txt weight="600">{label}</Txt></Row>
    </Pressable>
  )
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: Math.max(insets.bottom, 12) + 8 }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginTop: 10 }} />
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} style={{ position: 'absolute', left: t.spacing.lg, top: 24 }}>
            <Ionicons name="close" size={26} color={t.colors.text} />
          </Pressable>
          <View style={{ alignItems: 'center', paddingTop: 36, paddingBottom: 18, gap: 18 }}>
            {uri ? <Image source={{ uri }} style={{ width: 150, height: 150 }} resizeMode="contain" accessibilityIgnoresInvertColors />
              : emoji ? <Text style={{ fontSize: 110, lineHeight: 140 }}>{emoji}</Text>
              : <View style={{ width: 150, height: 150 }} />}
            <Txt size="sm" muted>{s('stk15.from')}</Txt>
          </View>
          <View style={{ height: 1, backgroundColor: t.colors.border }} />
          {item(favourite ? 'star' : 'star-outline', favourite ? s('stk15.isFavourite') : s('stk15.favourite'), onFavourite, favourite)}
          {onEdit && item('pencil-outline', s('stk15.edit'), onEdit)}
          {item('add-circle-outline', s('stk15.create'), onCreate)}
          {item('checkmark-circle-outline', s('stk15.select'), onSelect)}
        </Pressable>
      </Pressable>
    </Modal>
  )
}
