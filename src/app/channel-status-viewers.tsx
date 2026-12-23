import { FlatList, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Screen, Header, Txt, Row, Loader, Empty } from '../ui/components'
import { PhotoAvatar } from '../ui/PhotoAvatar'
import { useTheme, BRAND } from '../ui/theme'
import { channelsApi } from '../modules/round5'
import { useT7 } from '../core/i18n/extra/tester1223'
import { errorMessage } from '../shared/errors'
import { StatusThumb, statusWhen } from './channel-info'

/** 23 Dec (tester row 41 + owner mockup "Status Viewers"): who viewed a channel status (admins only; names, never numbers). */
export default function ChannelStatusViewers() {
  const t = useTheme()
  const t7 = useT7()
  const router = useRouter()
  const { id, statusId } = useLocalSearchParams<{ id: string; statusId: string }>()
  const ch = useQuery({ queryKey: ['channel', id], queryFn: () => channelsApi.get(id!), enabled: !!id })
  const list = useQuery({ queryKey: ['channel', id, 'status'], queryFn: () => channelsApi.statuses(id!), enabled: !!id })
  const q = useQuery({ queryKey: ['channel', id, 'status', statusId, 'viewers'], queryFn: () => channelsApi.statusViewers(id!, statusId!), enabled: !!id && !!statusId })
  const s = list.data?.find((x) => x.id === statusId)
  const total = q.data?.total ?? 0
  return (
    <Screen>
      <Header title={t7('t7.st.viewersTitle')} onBack={() => router.back()} />
      {q.isLoading ? <Loader /> : !q.data ? <Empty icon="eye-off-outline" title={t7('t7.st.viewersTitle')} message={errorMessage(q.error, '')} /> : (
        <FlatList
          data={q.data.viewers}
          keyExtractor={(v) => v.userId}
          contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: 32 }}
          ListHeaderComponent={
            <View style={{ gap: 12, paddingBottom: 8 }}>
              {s && (
                <Row gap={12}>
                  <StatusThumb s={s} size={56} />
                  <View style={{ flex: 1 }}>
                    <Txt size="sm" muted>{t7('t7.st.postedBy')}</Txt>
                    <Txt weight="800">{ch.data?.name ?? ''}</Txt>
                    <Txt size="sm" muted>{statusWhen(s.createdAt)}</Txt>
                  </View>
                </Row>
              )}
              <View style={{ height: 44, borderRadius: 12, borderWidth: 1.5, borderColor: BRAND.violet, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }}>
                <Ionicons name="eye-outline" size={20} color={t.colors.text} />
                <Txt weight="800" size="lg">{total === 1 ? t7('t7.st.view1') : t7('t7.st.views', { n: total.toLocaleString('en-IN') })}</Txt>
              </View>
              <Txt weight="800" size="lg">{t7('t7.st.viewedBy', { n: total.toLocaleString('en-IN') })}</Txt>
            </View>
          }
          ItemSeparatorComponent={() => <View style={{ height: 1, marginLeft: 58, backgroundColor: t.colors.border }} />}
          renderItem={({ item }) => (
            <Row gap={12} style={{ paddingVertical: 10 }}>
              <PhotoAvatar name={item.displayName} id={item.userId} size={46} avatarUpdatedAt={item.avatarUpdatedAt} />
              <View style={{ flex: 1 }}>
                <Txt weight="700" numberOfLines={1}>{item.displayName || '—'}</Txt>
                <Txt size="sm" muted>{t7('t7.st.viewedAt', { when: statusWhen(item.viewedAt) })}</Txt>
              </View>
            </Row>
          )}
          ListEmptyComponent={<Txt muted style={{ textAlign: 'center', paddingTop: 24 }}>{t7('t7.st.noViews')}</Txt>}
        />
      )}
    </Screen>
  )
}
