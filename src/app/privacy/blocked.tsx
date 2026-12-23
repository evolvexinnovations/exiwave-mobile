import { View, FlatList } from 'react-native'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Row, Header, Button, Empty, Loader } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { contactsApi } from '../../modules/contacts'
import { useT } from '../../core/i18n'

export default function Blocked() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['blocks'], queryFn: async () => (await contactsApi.blocks(0, 100)).items })
  async function unblock(userId: string) { await contactsApi.unblock(userId); qc.invalidateQueries({ queryKey: ['blocks'] }) }
  return (
    <Screen>
      <Header title={tr('privacy.blocked')} onBack={() => router.back()} />
      {q.isLoading ? <Loader /> : (
        <FlatList
          data={q.data ?? []}
          keyExtractor={(b) => b.userId}
          renderItem={({ item }) => (
            <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 10 }}>
              <PeerAvatar name={item.displayName} id={item.userId} size={44} />
              <Txt weight="600" style={{ flex: 1 }}>{item.displayName || tr('blocked.user')}</Txt>
              <Button title={tr('common.unblock')} variant="secondary" style={{ height: 34, paddingHorizontal: 14 }} onPress={() => unblock(item.userId)} />
            </Row>
          )}
          ListEmptyComponent={<View style={{ height: 400 }}><Empty icon="ban-outline" title={tr('blocked.empty.title')} message={tr('blocked.empty.hint')} /></View>}
        />
      )}
    </Screen>
  )
}
