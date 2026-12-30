import { useState } from 'react'
import { FlatList, View, Pressable, Image, Linking, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Screen, Header, Txt, Row, Loader, Empty } from '../ui/components'
import { useTheme, BRAND } from '../ui/theme'
import { channelsApi } from '../modules/round5'
import { useAuthedImage } from '../hooks/useAvatar'
import { useT7 } from '../core/i18n/extra/tester1223'
import { shortDate } from '../shared/time'

type Tab = 'media' | 'links' | 'files'

/** 23 Dec (tester row 27): Channel Info → Media, Links & Files — photos, links and (none: channels can't post files). */
export default function ChannelMedia() {
  const t = useTheme()
  const t7 = useT7()
  const router = useRouter()
  const { width } = useWindowDimensions()
  const { id } = useLocalSearchParams<{ id: string }>()
  const [tab, setTab] = useState<Tab>('media')
  const q = useQuery({ queryKey: ['channel', id, 'shared'], queryFn: () => channelsApi.shared(id!), enabled: !!id })
  const tile = Math.floor((width - t.spacing.lg * 2 - 8) / 3)
  return (
    <Screen>
      <Header title={t7('t7.ci.media')} onBack={() => router.back()} />
      <View style={{ flexDirection: 'row', marginHorizontal: t.spacing.lg, marginBottom: 12, borderRadius: 14, borderWidth: 1, borderColor: t.colors.glassBorder, overflow: 'hidden' }}>
        {(['media', 'links', 'files'] as const).map((k) => {
          const on = tab === k
          return (
            <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? BRAND.violet : 'transparent' }}>
              <Txt weight="800" size="sm" color={on ? '#fff' : t.colors.text}>{t7(`t7.md.${k}`)}</Txt>
            </Pressable>
          )
        })}
      </View>
      {q.isLoading ? <Loader /> : tab === 'media' ? (
        <FlatList key="media" data={q.data?.media ?? []} numColumns={3} keyExtractor={(m) => m.postId}
          columnWrapperStyle={{ gap: 4 }} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: 4, paddingBottom: 32 }}
          renderItem={({ item }) => <MediaTile channelId={id!} postId={item.postId} mediaUrl={item.mediaUrl} mediaType={item.mediaType} size={tile} />}
          ListEmptyComponent={<Empty icon="images-outline" title={t7('t7.md.noMedia')} />} />
      ) : tab === 'links' ? (
        <FlatList key="links" data={q.data?.links ?? []} keyExtractor={(l, i) => `${l.postId}:${i}`}
          contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: 32 }}
          ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: t.colors.border }} />}
          renderItem={({ item }) => (
            <Pressable onPress={() => void Linking.openURL(item.url)} accessibilityRole="link" style={({ pressed }) => [{ paddingVertical: 12 }, pressed && { opacity: 0.7 }]}>
              <Row gap={12}>
                <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: t.colors.primary + '24', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="link" size={20} color="#C4B5FD" /></View>
                <View style={{ flex: 1 }}>
                  <Txt weight="700" color="#93C5FD" numberOfLines={1}>{item.url}</Txt>
                  {!!item.text && <Txt size="sm" muted numberOfLines={2}>{item.text}</Txt>}
                  <Txt size="xs" faint>{shortDate(item.createdAt)}</Txt>
                </View>
              </Row>
            </Pressable>
          )}
          ListEmptyComponent={<Empty icon="link-outline" title={t7('t7.md.noLinks')} />} />
      ) : <Empty icon="document-outline" title={t7('t7.md.files')} message={t7('t7.md.noFiles')} />}
    </Screen>
  )
}

function MediaTile({ channelId, postId, mediaUrl, mediaType, size }: { channelId: string; postId: string; mediaUrl: string | null; mediaType: string | null; size: number }) {
  const uri = useAuthedImage(mediaUrl ? null : `chp:${postId}`, mediaUrl ? null : 'v1', () => channelsApi.image(channelId, postId))
  const src = mediaUrl && mediaType !== 'video' ? mediaUrl : uri
  return (
    <View style={{ width: size, height: size, borderRadius: 8, overflow: 'hidden', backgroundColor: '#2A1C52', alignItems: 'center', justifyContent: 'center' }}>
      {src ? <Image source={{ uri: src }} style={{ width: size, height: size }} /> : <Ionicons name={mediaType === 'video' ? 'play' : 'image-outline'} size={24} color="#C4B5FD" />}
    </View>
  )
}
