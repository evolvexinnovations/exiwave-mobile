import { useEffect, useState } from 'react'
import { View, FlatList, Pressable, Image, Alert } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header, Empty } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useR8T } from '../../core/i18n/extra/round8more'
import { useChatExtras } from '../../features/chat/chatExtras'
import { StickerMaker, pickStickerPhoto } from '../../features/stickers/StickerMaker'

/**
 * My stickers: the saved/made stickers, and "Create sticker" (photo → square crop → 512×512 WebP).
 * `/stickers?create=1` opens the photo picker straight away (for a "Create sticker" link elsewhere,
 * e.g. the chat sticker picker).
 */
export default function MyStickers() {
  const t = useTheme()
  const r8 = useR8T()
  const router = useRouter()
  const { create } = useLocalSearchParams<{ create?: string }>()
  const saved = useChatExtras((s) => s.savedStickers)
  const [source, setSource] = useState<{ uri: string; width: number; height: number } | null>(null)

  async function startCreate() { const p = await pickStickerPhoto(); if (p) setSource(p) }
  useEffect(() => {
    if (create !== '1') return
    const h = setTimeout(() => { void startCreate() }, 0)
    return () => clearTimeout(h)
  }, [create])

  function remove(id: string) {
    Alert.alert(r8('r8.sk.remove'), undefined, [
      { text: r8('r8.sk.cancel'), style: 'cancel' },
      { text: r8('r8.sk.remove'), style: 'destructive', onPress: () => useChatExtras.getState().removeSticker(id) }
    ])
  }

  return (
    <Screen>
      <Header title={r8('r8.sk.title')} onBack={() => router.back()} />
      <Pressable onPress={() => { void startCreate() }} accessibilityRole="button"
        style={({ pressed }) => [{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.md, flexDirection: 'row', alignItems: 'center', gap: 12, padding: t.spacing.md, borderRadius: t.radius.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.colors.primary }, pressed && { opacity: 0.7 }]}>
        <Ionicons name="add-circle" size={26} color={t.colors.primary} />
        <Txt weight="700" color={t.colors.primary}>{r8('r8.sk.create')}</Txt>
      </Pressable>
      <FlatList
        data={saved}
        keyExtractor={(x) => x.id}
        numColumns={4}
        contentContainerStyle={{ paddingHorizontal: 8 }}
        ListEmptyComponent={<View style={{ paddingTop: 30 }}><Empty icon="happy-outline" title={r8('r8.sk.title')} message={r8('r8.sk.empty')} /></View>}
        renderItem={({ item }) => (
          <Pressable onLongPress={() => remove(item.id)} accessibilityRole="imagebutton" accessibilityHint={r8('r8.sk.remove')}
            style={({ pressed }) => [{ flex: 1 / 4, aspectRatio: 1, padding: 6 }, pressed && { opacity: 0.6 }]}>
            <Image source={{ uri: item.uri }} style={{ flex: 1 }} resizeMode="contain" />
          </Pressable>
        )}
      />
      <StickerMaker source={source} onClose={() => setSource(null)} onSaved={() => setSource(null)} />
    </Screen>
  )
}
