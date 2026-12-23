import { FlatList, Pressable, View, Alert } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Txt, Row, Empty } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useSpT } from '../../core/i18n/extra/space1223'
import { channelsApi, type BlockedChannel } from '../../modules/round5'
import { errorMessage } from '../../shared/errors'
import { SpaceScreen } from '../../features/spaces/SpaceParts'
import { ChannelBadge } from '../channels'

/** 23 Dec (owner mockup): Channels Settings → Privacy → Blocked Channels, each with Unblock. */
export default function ChannelBlocked() {
  const t = useTheme()
  const sp = useSpT()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['channels', 'blocked'], queryFn: channelsApi.blocked })
  async function unblock(c: BlockedChannel) {
    try {
      await channelsApi.unblock(c.id)
      qc.setQueryData(['channels', 'blocked'], (old: BlockedChannel[] | undefined) => old?.filter((x) => x.id !== c.id))
      void qc.invalidateQueries({ queryKey: ['channels', 'dir'] })
    } catch (e) { Alert.alert(sp('sp.ch.unblock'), errorMessage(e)) }
  }
  const data = q.data ?? []
  return (
    <SpaceScreen title={sp('sp.ch.blocked')} scroll={false}>
      <FlatList
        data={data}
        keyExtractor={(c) => c.id}
        contentContainerStyle={data.length === 0 ? { flex: 1 } : { paddingBottom: 32 }}
        ItemSeparatorComponent={() => <View style={{ height: 1, marginLeft: 66, backgroundColor: t.colors.border }} />}
        renderItem={({ item }) => (
          <Row gap={12} style={{ paddingVertical: 12 }}>
            <ChannelBadge size={52} name={item.name} id={item.id} />
            <View style={{ flex: 1 }}>
              <Txt weight="800" size="lg" numberOfLines={1}>{item.name}</Txt>
              <Txt size="sm" muted>{sp(`sp.cat.${item.category}`)}</Txt>
            </View>
            <Pressable onPress={() => void unblock(item)} accessibilityRole="button" accessibilityLabel={`${sp('sp.ch.unblock')} ${item.name}`}
              style={({ pressed }) => [{ paddingHorizontal: 14, height: 34, borderRadius: 10, borderWidth: 1, borderColor: '#A78BFA', backgroundColor: t.colors.primary + '22', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
              <Txt size="sm" weight="700">{sp('sp.ch.unblock')}</Txt>
            </Pressable>
          </Row>
        )}
        ListEmptyComponent={q.isLoading ? null : <Empty icon="ban-outline" title={sp('sp.ch.blockedNone')} />}
      />
    </SpaceScreen>
  )
}
