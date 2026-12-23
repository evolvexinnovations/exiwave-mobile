import { FlatList, Pressable, View, Alert } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Row, Empty } from '../../../ui/components'
import { PeerAvatar } from '../../../ui/PhotoAvatar'
import { useTheme } from '../../../ui/theme'
import { groupLinksApi } from '../../../modules/parity'
import { errorMessage } from '../../../shared/errors'
import { useParT } from '../../../core/i18n/extra/parity'
import { shortDate } from '../../../shared/time'

/** Admins: people who asked to join through the link while "Approve new members" is on. */
export default function JoinRequests() {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const qc = useQueryClient()
  const { id } = useLocalSearchParams<{ id: string }>()
  const q = useQuery({ queryKey: ['group', id, 'requests'], queryFn: () => groupLinksApi.requests(id!), enabled: !!id })
  async function decide(userId: string, approve: boolean) {
    try {
      if (approve) await groupLinksApi.approve(id!, userId); else await groupLinksApi.reject(id!, userId)
      void q.refetch(); void qc.invalidateQueries({ queryKey: ['group', id] }); void qc.invalidateQueries({ queryKey: ['group', id, 'settings'] })
    } catch (e) { Alert.alert(par('par.requests.title'), errorMessage(e)) }
  }
  return (
    <Screen>
      <Header title={par('par.requests.title')} onBack={() => router.back()} />
      <FlatList
        data={q.data ?? []}
        keyExtractor={(r) => r.userId}
        contentContainerStyle={(q.data?.length ?? 0) === 0 ? { flex: 1 } : { paddingHorizontal: t.spacing.lg }}
        renderItem={({ item }) => (
          <Row style={{ paddingVertical: 12, gap: 12 }}>
            <PeerAvatar name={item.displayName} id={item.userId} size={44} />
            <View style={{ flex: 1 }}>
              <Txt weight="700" numberOfLines={1}>{item.displayName || '—'}</Txt>
              <Txt size="xs" muted>{shortDate(item.requestedAt)}</Txt>
            </View>
            <Pressable onPress={() => { void decide(item.userId, false) }} accessibilityRole="button" style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
              <Txt weight="700" color={t.colors.danger}>{par('par.requests.reject')}</Txt>
            </Pressable>
            <Pressable onPress={() => { void decide(item.userId, true) }} accessibilityRole="button" style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: t.colors.primary }}>
              <Txt weight="800" color="#fff">{par('par.requests.approve')}</Txt>
            </Pressable>
          </Row>
        )}
        ListEmptyComponent={<Empty icon="person-add-outline" title={par('par.requests.empty')} />}
      />
    </Screen>
  )
}
