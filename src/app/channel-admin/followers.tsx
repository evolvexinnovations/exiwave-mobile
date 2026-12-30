import { View, FlatList, Pressable, ActivityIndicator } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Screen, Header, Txt, Empty, Loader, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { PhotoAvatar } from '../../ui/PhotoAvatar'
import { channelsApi } from '../../modules/round5'
import { useCaT } from '../../core/i18n/extra/channelAdmin1203'
import { errorMessage } from '../../shared/errors'
import { shortDate } from '../../shared/time'

/** 3 Dec (owner): a channel's admins see who follows it — names and photos, never phone numbers. The server checks the role. */
export default function ChannelFollowers() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const t = useTheme()
  const ca = useCaT()
  const router = useRouter()
  const q = useInfiniteQuery({
    queryKey: ['channel', id, 'followers'],
    queryFn: ({ pageParam }) => channelsApi.followers(id!, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.hasNext ? last.page + 1 : undefined),
    enabled: !!id
  })
  const items = (q.data?.pages ?? []).flatMap((p) => p.items)
  const total = q.data?.pages[0]?.totalItems
  const back = () => (router.canGoBack() ? router.back() : router.replace(`/channel/${id}` as never))

  return (
    <Screen>
      <Header title={ca('ca.followers')} subtitle={total !== undefined ? String(total) : undefined} onBack={back} />
      {q.isLoading ? <Loader /> : q.isError ? (
        <Empty icon="cloud-offline-outline" title={ca('ca.loadFailed')} message={errorMessage(q.error)} actionTitle={ca('ca.retry')} onAction={() => void q.refetch()} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(f) => f.userId}
          contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: 24, flexGrow: items.length ? undefined : 1 }}
          ListHeaderComponent={<Txt size="sm" muted style={{ paddingVertical: 10 }}>{ca('ca.followersHint')}</Txt>}
          ListEmptyComponent={<Empty icon="people-outline" title={ca('ca.noFollowers')} />}
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`/contact/${item.userId}` as never)} accessibilityRole="button" accessibilityLabel={item.displayName}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
              <PhotoAvatar name={item.displayName} id={item.userId} size={44} avatarUpdatedAt={item.avatarUpdatedAt} />
              <View style={{ flex: 1 }}>
                <Txt weight="600" numberOfLines={1}>{item.displayName}</Txt>
                <Txt size="xs" muted>{ca('ca.followedOn', { date: shortDate(item.followedAt) })}</Txt>
              </View>
              {!!item.role && <Txt size="xs" weight="700" color={t.colors.primary}>{ca(item.role === 'OWNER' ? 'ca.owner' : 'ca.admin')}</Txt>}
            </Pressable>
          )}
          ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={t.colors.primary} />
            : q.hasNextPage ? <Button title={ca('ca.more')} variant="ghost" onPress={() => void q.fetchNextPage()} /> : null}
        />
      )}
    </Screen>
  )
}
